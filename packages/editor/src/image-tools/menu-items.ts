/**
 * Itens das ferramentas de imagem no MENU DA IMAGEM (botão direito — M1). **Ainda não recolhidos**: o menu só lê
 * `src/**\/*.menu.ts` e os itens precisam dos comandos de `ui-commands.ts` registrados (o teste
 * `commands-ui-window.test.ts` confere que todo item tem comando). O GANCHO (CONTRACT, seção M1), junto com o dos
 * comandos, é um arquivo novo de UMA linha — `src/image-tools/image-tools.menu.ts`:
 *
 *     export { IMAGE_TOOLS_MENU_ITEMS as MENU_ITEMS } from './menu-items.ts';
 *
 * Os itens SOMEM numa forma (`hideWhenDisabled`), como os de imagem do E08.
 */
import type { MenuItemDef } from '../app/menus/contrib.ts';

export const IMAGE_TOOLS_MENU_ITEMS: readonly MenuItemDef[] = [
  { menu: 'object', command: 'picture.removeBackground', group: 'picture', order: 63, hideWhenDisabled: true },
  { menu: 'object', command: 'picture.transparentColor', group: 'picture', order: 64, hideWhenDisabled: true },
  { menu: 'object', command: 'picture.restoreOriginal', group: 'picture', order: 65, hideWhenDisabled: true },
];
