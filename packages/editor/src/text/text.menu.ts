/**
 * Menu de contexto do OBJETO (dono: E09): Editar Texto e o autoajuste do texto (o mesmo que o painel
 * Formatar › Caixa de Texto do E08 mostra). O desenho do menu é do E03 (`app/menus/`). Um grupo só, e
 * SOMEM fora de uma forma (imagem, controle — `hideWhenDisabled`, E14).
 */
import type { MenuItemDef } from '../app/menus/contrib.ts';

export const MENU_ITEMS: readonly MenuItemDef[] = [
  { menu: 'object', command: 'text.edit', group: 'text', order: 20, hideWhenDisabled: true },
  { menu: 'object', command: 'text.autofitShrink', group: 'text', order: 21, hideWhenDisabled: true },
  { menu: 'object', command: 'text.autofitShape', group: 'text', order: 22, hideWhenDisabled: true },
  { menu: 'object', command: 'text.autofitNone', group: 'text', order: 23, hideWhenDisabled: true },
];
