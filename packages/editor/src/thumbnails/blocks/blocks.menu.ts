/**
 * Itens dos BLOCOS DE FALAS no menu de contexto das miniaturas (dono: V09): valem para o bloco do slide ATIVO (o
 * botão direito numa miniatura — ou num bloco recolhido — fora da seleção a seleciona). Pelo teclado: Shift+F10 /
 * tecla Menu na faixa. Somem quando não valem (projeto sem slide vinculado, slide fora de bloco).
 */
import type { MenuItemDef } from '../../app/menus/contrib.ts';

export const MENU_ITEMS: readonly MenuItemDef[] = [
  { menu: 'thumbnails', command: 'blocks.expand', group: 'blocks', order: 60, hideWhenDisabled: true },
  { menu: 'thumbnails', command: 'blocks.collapse', group: 'blocks', order: 61, hideWhenDisabled: true },
  { menu: 'thumbnails', command: 'blocks.select', group: 'blocks', order: 62, hideWhenDisabled: true },
  { menu: 'thumbnails', command: 'blocks.collapseAll', group: 'blocks', order: 63, hideWhenDisabled: true },
  { menu: 'thumbnails', command: 'blocks.expandAll', group: 'blocks', order: 64, hideWhenDisabled: true },
];
