/**
 * Itens das ZONAS DE MÚSICA no menu de contexto das miniaturas (dono: V06): valem para o slide ATIVO (o botão direito
 * numa miniatura fora da seleção a seleciona; numa barra de zona, seleciona o slide naquela altura). Pelo teclado:
 * Shift+F10/tecla Menu na faixa.
 */
import type { MenuItemDef } from '../../app/menus/contrib.ts';

export const MENU_ITEMS: readonly MenuItemDef[] = [
  { menu: 'thumbnails', command: 'music.stopHere', group: 'music', order: 50, hideWhenDisabled: true },
  { menu: 'thumbnails', command: 'music.newZone', group: 'music', order: 51 },
  { menu: 'thumbnails', command: 'music.extendHere', group: 'music', order: 52, hideWhenDisabled: true },
];
