/**
 * Menus de contexto dos LAYOUTS DE JOGO (V05): no objeto do palco, "Criar layout a partir da seleção…" e
 * "Editar no Slide Mestre" (objeto que vem do layout); nas miniaturas, "Nova Fala na cena…". Somem onde não
 * valem (projeto que ainda não usa a camada de VN, objeto que não é do layout).
 */
import type { MenuItemDef } from '../app/menus/contrib.ts';

export const MENU_ITEMS: readonly MenuItemDef[] = [
  { menu: 'object', command: 'layout.editInMaster', group: 'layout', order: 36, hideWhenDisabled: true },
  { menu: 'object', command: 'layout.fromSelection', group: 'layout', order: 37, hideWhenDisabled: true },
  { menu: 'thumbnails', command: 'layout.newLineInScene', group: 'slides', order: 21.2, hideWhenDisabled: true },
];
