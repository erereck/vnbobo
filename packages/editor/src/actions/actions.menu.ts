/**
 * Itens do E11 nos menus de contexto (o desenho é do E03): no OBJETO (e no texto em edição, que abre
 * o mesmo menu) "Link", "Editar Link…", "Remover Link", "Configurações de Ação" e "Recebe Toque"; no
 * palco sem objeto, "Ao Entrar/Sair do Slide". Cada item é um `UiCommand` (habilitado/rótulo vêm dele).
 *
 * Como no PowerPoint (E14): "Link" sem link; com link, "Editar Link…" e "Remover Link" no lugar dele — e o grupo
 * logo depois de Trazer/Enviar, acima da dobra num laptop de 1366 × 768.
 */
import type { MenuItemDef } from '../app/menus/contrib.ts';

export const MENU_ITEMS: readonly MenuItemDef[] = [
  { menu: 'object', command: 'insert.link', group: 'link', order: 45, hideWhen: 'link.edit' },
  { menu: 'object', command: 'link.edit', group: 'link', order: 46, hideWhenDisabled: true },
  { menu: 'object', command: 'link.remove', group: 'link', order: 47, hideWhenDisabled: true },
  { menu: 'object', command: 'game.actionSettings', group: 'link', order: 48 },
  { menu: 'object', command: 'game.uiElement', group: 'link', order: 49 },
  { menu: 'canvas', command: 'game.slideEvents', group: 'game', order: 80 },
];
