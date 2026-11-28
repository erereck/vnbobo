/**
 * Desenho dos MENUS DE CONTEXTO (dono: E03; itens de cada tarefa em `src/<área>/*.menu.ts` —
 * `contrib.ts`): botão direito no palco, nas miniaturas, numa seção, no Painel de Seleção…
 * (`zones.ts` decide qual). Cada item é um `UiCommand` (rótulo, atalho do perfil de teclado,
 * habilitado/marcado); planejados ficam esmaecidos com "em breve"; grupos separados por linha.
 * Shift+F10 e a tecla Menu abrem o menu da região com o foco (o navegador manda o mesmo evento
 * `contextmenu`). Como no Office, o menu CABE na janela: abre abaixo do ponto e, sem lugar, vira para
 * cima ou desliza (cobrindo o ponto); numa janela mais baixa que ele, rola.
 *
 * Pelo TECLADO (E14, pendência da onda A): o Chromium manda o `contextmenu` de Shift+F10/tecla Menu com o
 * CENTRO do elemento com o foco, não 0,0 — a origem vem da TECLA (a mesma marca de `thumbnails/keyboard-menu.ts`,
 * agora na janela inteira) e o menu abre junto do que está ATIVO na região: o objeto selecionado no palco (a
 * parte dele que está na tela), o slide no palco vazio, a linha do Painel de Seleção/Animação com o foco. Ao
 * fechar sem comando (Esc, clique fora), o foco volta ao elemento que o tinha (antes ia para o `body` e as setas
 * paravam até um clique).
 */
import { Menu, MenuDivider, MenuItem, MenuList, MenuPopover } from '@fluentui/react-components';
import { Fragment, useEffect, type MouseEvent as ReactMouseEvent } from 'react';
import { pendingNote, type UiCommandRegistry } from '../../commands-ui/registry.ts';
import { displayShortcut, isTypingTarget } from '../../commands-ui/shortcuts.ts';
import type { EditorStore } from '../../doc/store.ts';
import { useEditor, useEditorEnv, type EditorEnv } from '../env.tsx';
import { menuItems, type MenuId, type MenuItemDef } from './contrib.ts';
import { isContextMenuKey } from '../../thumbnails/keyboard-menu.ts';
import { menuZoneAt, prepareZone, type MenuZone } from './zones.ts';

/** Visão: menu de contexto aberto (`view.ext[CONTEXT_MENU_EXT]`). */
export const CONTEXT_MENU_EXT = 'contextMenu';

export interface OpenContextMenu {
  menu: MenuId;
  /** Ponto da tela (px) onde o menu abre. */
  x: number;
  y: number;
}

export function openContextMenu(store: EditorStore, menu: MenuId, x: number, y: number): void {
  store.getState().setViewExt(CONTEXT_MENU_EXT, { menu, x, y } satisfies OpenContextMenu);
}

export function closeContextMenu(store: EditorStore): void {
  if (store.getState().view.ext[CONTEXT_MENU_EXT]) store.getState().setViewExt(CONTEXT_MENU_EXT, undefined);
}

/**
 * Marca de "o próximo `contextmenu` veio do TECLADO" (Shift+F10/tecla Menu — no Windows a tecla Menu dispara o
 * `contextmenu` no keyup, a marca atravessa os dois). Qualquer outra tecla ou um ponteiro apertado desmarca: o
 * botão direito do mouse continua abrindo no ponto do clique. Instalada pelo `ContextMenuHost` na janela.
 */
let keyboardMark = false;
/** Elemento que tinha o foco quando o menu abriu (o foco volta para ele quando o menu fecha sem comando). */
let opener: HTMLElement | null = null;

/** `keydown` (captura da janela): marca Shift+F10/tecla Menu. Exportado para testes. */
export function markContextMenuKey(
  e: Pick<KeyboardEvent, 'key' | 'shiftKey' | 'ctrlKey' | 'altKey' | 'metaKey'>,
): void {
  keyboardMark = isContextMenuKey(e);
}

/** O primeiro elemento de `root` cujo atributo `attr` é `value` (IDs com `/` e `.` sem escapar seletor). */
function byAttr(root: ParentNode | null | undefined, selector: string, attr: string, value: string): Element | null {
  for (const el of root?.querySelectorAll(selector) ?? []) if (el.getAttribute(attr) === value) return el;
  return null;
}

/** Ponto do menu aberto pelo teclado: junto do que está ATIVO na região (`null` = o do evento). */
export function keyboardMenuPoint(
  zone: MenuZone,
  store: EditorStore,
  target: EventTarget | null,
): { x: number; y: number } | null {
  const st = store.getState();
  const canvas = document.querySelector('[data-testid="slide-canvas"]');
  const near = (el: Element | null | undefined): { x: number; y: number } | null => {
    const r = el?.getBoundingClientRect();
    if (!r || (r.width === 0 && r.height === 0 && r.left === 0 && r.top === 0)) return null;
    return { x: r.left + Math.min(24, r.width / 2), y: r.top + Math.min(24, r.height / 2) };
  };
  switch (zone.menu) {
    case 'thumbnails':
      return near(document.querySelector('[data-testid="thumbnails"] [aria-selected="true"]'));
    case 'object': {
      const id = st.selection.objects[0];
      const el = id ? byAttr(canvas, '[data-nv-id]', 'data-nv-id', id) : null;
      const r = el?.getBoundingClientRect();
      const c = canvas?.getBoundingClientRect();
      if (!r || !c) return near(canvas);
      // a parte do objeto que está na tela do palco (objeto maior que o slide ou fora dele)
      const left = Math.max(r.left, c.left);
      const top = Math.max(r.top, c.top);
      const right = Math.min(r.right, c.right);
      const bottom = Math.min(r.bottom, c.bottom);
      if (right <= left || bottom <= top) return near(canvas);
      return { x: Math.round((left + right) / 2), y: Math.round((top + bottom) / 2) };
    }
    case 'canvas':
      return near(canvas?.querySelector('[data-testid="slide-page"]') ?? canvas);
    case 'selectionPane':
    case 'animationPane': {
      const el = target as Element | null;
      const row =
        el?.closest?.('[role="treeitem"], [role="option"]') ??
        document.querySelector(
          zone.menu === 'selectionPane'
            ? '[data-testid="selection-pane"] [aria-selected="true"]'
            : '[data-testid="animation-pane"] [aria-selected="true"]',
        );
      return near(row ?? el);
    }
    default:
      return near(target as Element | null);
  }
}

/**
 * Itens VISÍVEIS agora (`hideWhenDisabled`/`hideWhen` — o que não vale para o objeto some, como no PowerPoint),
 * agrupados; grupo que ficou vazio sai junto com o separador.
 */
export function visibleMenuGroups(menu: MenuId, registry: UiCommandRegistry, env: EditorEnv): MenuItemDef[][] {
  const enabled = (id: string): boolean => {
    const cmd = registry.get(id);
    return !!cmd && !cmd.pending && registry.isEnabled(cmd, env);
  };
  return menuGroups(menu, registry)
    .map((g) =>
      g.filter((item) => {
        if (item.hideWhen && enabled(item.hideWhen)) return false;
        return !item.hideWhenDisabled || enabled(item.command);
      }),
    )
    .filter((g) => g.length > 0);
}

/** Itens do menu que apontam para comandos registrados, agrupados (separador entre grupos). */
export function menuGroups(menu: MenuId, registry: UiCommandRegistry): MenuItemDef[][] {
  const groups: MenuItemDef[][] = [];
  let last: string | null = null;
  for (const item of menuItems(menu)) {
    if (!registry.get(item.command)) continue;
    if (item.group !== last) groups.push([]);
    last = item.group;
    groups[groups.length - 1]?.push(item);
  }
  return groups;
}

/**
 * `onContextMenu` da janela: acha a região, prepara a seleção e abre o menu dela. Campo de texto
 * (Anotações, caixas) fica com o menu do navegador (colar, corretor ortográfico).
 */
export function handleContextMenu(
  e: ReactMouseEvent | MouseEvent,
  store: EditorStore,
  registry: UiCommandRegistry,
): void {
  if (isTypingTarget(e.target)) return;
  const zone = menuZoneAt(e.target, store);
  if (!zone) return;
  e.preventDefault();
  if (!menuGroups(zone.menu, registry).length) return;
  const keyboard = keyboardMark || (e.clientX === 0 && e.clientY === 0);
  keyboardMark = false;
  const active = typeof document !== 'undefined' ? document.activeElement : null;
  opener = active instanceof HTMLElement && active !== document.body ? active : null;
  prepareZone(zone, store);
  let { clientX: x, clientY: y } = e;
  if (keyboard) {
    // pelo teclado (Shift+F10, tecla Menu): junto do que está ativo na região
    const p = keyboardMenuPoint(zone, store, e.target);
    if (p) ({ x, y } = p);
  }
  openContextMenu(store, zone.menu, x, y);
}

/** O menu aberto (montado pela janela). Fechado, não assina nada além da própria visão. */
export function ContextMenuHost({ registry }: { registry: UiCommandRegistry }) {
  const open = useEditor((s) => s.view.ext[CONTEXT_MENU_EXT] as OpenContextMenu | undefined);
  useEffect(() => {
    const onKey = (e: KeyboardEvent): void => markContextMenuKey(e);
    const onPointer = (): void => void (keyboardMark = false);
    window.addEventListener('keydown', onKey, true);
    window.addEventListener('pointerdown', onPointer, true);
    return () => {
      window.removeEventListener('keydown', onKey, true);
      window.removeEventListener('pointerdown', onPointer, true);
    };
  }, []);
  return open ? <OpenMenu open={open} registry={registry} /> : null;
}

/**
 * Posição do menu: abaixo do ponto, alinhado à esquerda; sem lugar embaixo, vira (`flip`) ou DESLIZA
 * na vertical cobrindo o ponto (`shiftToCoverTarget`) até caber; janela mais baixa que o menu =
 * altura limitada com rolagem (`autoSize`). Medido no Edge (`e2e/E03-window.ts`): sempre dentro da
 * janela.
 */
export const CONTEXT_MENU_POSITIONING = {
  position: 'below',
  align: 'start',
  shiftToCoverTarget: true,
  autoSize: 'height',
} as const;

function OpenMenu({ open, registry }: { open: OpenContextMenu; registry: UiCommandRegistry }) {
  const env = useEditorEnv();
  // reavaliar habilitado/marcado com o documento/seleção do momento (só enquanto aberto)
  useEditor((s) => s.doc);
  useEditor((s) => s.selection);
  const groups = visibleMenuGroups(open.menu, registry, env);
  if (!groups.length) return null;
  const { x, y } = open;
  const target = {
    getBoundingClientRect: () =>
      ({ x, y, left: x, top: y, right: x, bottom: y, width: 0, height: 0, toJSON: () => ({}) }) as DOMRect,
  };
  const close = (): void => closeContextMenu(env.store);
  /**
   * O menu fechou (Esc, clique fora, Tab ou um comando): o foco volta a quem o tinha quando o menu abriu — se
   * ninguém o levou para outro lugar (o clique fora já pôs o foco onde clicou; uma janela aberta pelo comando fica
   * com ele).
   */
  const dismiss = (): void => {
    const back = opener;
    opener = null;
    close();
    if (!back) return;
    requestAnimationFrame(() => {
      const now = document.activeElement;
      const lost = !now || now === document.body || !!now.closest?.('[data-context-menu]');
      if (lost && back.isConnected && env.store.getState().view.modals.length === 0)
        back.focus({ preventScroll: true });
    });
  };
  return (
    <Menu
      open
      positioning={{ target, ...CONTEXT_MENU_POSITIONING }}
      onOpenChange={(_, d) => {
        if (!d.open) dismiss();
      }}
    >
      <MenuPopover data-testid={`context-menu-${open.menu}`} data-context-menu={open.menu}>
        <MenuList>
          {groups.map((group, gi) => (
            <Fragment key={gi}>
              {gi > 0 ? <MenuDivider /> : null}
              {group.map((item) => {
                const cmd = registry.get(item.command);
                if (!cmd) return null;
                const enabled = registry.isEnabled(cmd, env);
                const checked = cmd.checked?.(env) === true;
                const key = registry.keysOf(cmd)[0];
                const Icon = cmd.icon;
                return (
                  <MenuItem
                    key={item.command}
                    data-command={item.command}
                    disabled={!enabled}
                    icon={checked ? <span aria-hidden="true">✓</span> : Icon ? <Icon /> : null}
                    secondaryContent={cmd.pending ? pendingNote(cmd) : key ? displayShortcut(key) : null}
                    onClick={() => {
                      dismiss();
                      registry.run(item.command, env);
                    }}
                  >
                    {cmd.label}
                  </MenuItem>
                );
              })}
            </Fragment>
          ))}
        </MenuList>
      </MenuPopover>
    </Menu>
  );
}
