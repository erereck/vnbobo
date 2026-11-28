/**
 * Menus de contexto da COMPACTAÇÃO (V07): **Compactar falas…** no menu da SEÇÃO (o alcance natural: uma seção, ou o
 * capítulo dela) e no das MINIATURAS (a seção do slide). A faixa (Jogo) é pedido ao arquiteto do editor.
 */
import type { MenuItemDef } from '../app/menus/contrib.ts';

export const MENU_ITEMS: readonly MenuItemDef[] = [
  { menu: 'section', command: 'compact.open', group: 'compact', order: 35 },
  { menu: 'thumbnails', command: 'compact.open', group: 'compact', order: 60, hideWhenDisabled: true },
];
