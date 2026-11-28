/**
 * Menu de contexto do Painel de Seleção (botão direito numa linha; dono: E07). Itens = comandos
 * de interface pelo ID (rótulo, atalho, habilitado e marcado vêm do comando); o desenho dos menus é
 * do E03 (`app/menus/`). Itens de outras tarefas ainda planejados aparecem desabilitados ("em breve").
 *
 * Curto de propósito (15 itens): Avançar/Recuar e Mostrar Tudo/Ocultar Tudo já são botões no topo do
 * painel (como no PowerPoint). Com eles o menu tinha 720 px; desde a 2ª retomada do E03 qualquer menu
 * vira para cima ou desliza para caber na janela, mas o menu curto continua mais fácil de ler.
 */
import type { MenuItemDef } from '../../app/menus/contrib.ts';

export const MENU_ITEMS: readonly MenuItemDef[] = [
  { menu: 'selectionPane', command: 'clipboard.cut', group: 'clipboard', order: 10 },
  { menu: 'selectionPane', command: 'clipboard.copy', group: 'clipboard', order: 11 },
  { menu: 'selectionPane', command: 'clipboard.paste', group: 'clipboard', order: 12 },
  { menu: 'selectionPane', command: 'selectionPane.rename', group: 'edit', order: 20 },
  { menu: 'selectionPane', command: 'object.duplicate', group: 'edit', order: 21 },
  { menu: 'selectionPane', command: 'object.delete', group: 'edit', order: 22 },
  { menu: 'selectionPane', command: 'selectionPane.toggleHidden', group: 'state', order: 30 },
  { menu: 'selectionPane', command: 'selectionPane.toggleLocked', group: 'state', order: 31 },
  { menu: 'selectionPane', command: 'game.uiElement', group: 'state', order: 32 },
  { menu: 'selectionPane', command: 'object.front', group: 'arrange', order: 40 },
  { menu: 'selectionPane', command: 'object.back', group: 'arrange', order: 43 },
  { menu: 'selectionPane', command: 'object.group', group: 'group', order: 50 },
  { menu: 'selectionPane', command: 'object.ungroup', group: 'group', order: 51 },
  { menu: 'selectionPane', command: 'insert.link', group: 'game', order: 60 },
  { menu: 'selectionPane', command: 'game.actionSettings', group: 'game', order: 61 },
];
