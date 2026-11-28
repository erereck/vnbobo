/**
 * Menu de contexto do Painel de Seleção (V05): "Editar no Slide Mestre" num objeto que vem do layout de
 * jogo (some nos outros objetos).
 */
import type { MenuItemDef } from '../../app/menus/contrib.ts';

export const MENU_ITEMS: readonly MenuItemDef[] = [
  { menu: 'selectionPane', command: 'layout.editInMaster', group: 'layout', order: 60, hideWhenDisabled: true },
];
