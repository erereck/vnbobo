/**
 * Itens do E06 nos menus (botão direito e menus suspensos da faixa; o desenho é do E03). O menu das
 * miniaturas e o do Painel de Seleção já listam Recortar/Copiar/Colar e Agrupar (E04, E07).
 *
 * - `object` (botão direito num objeto do palco): Recortar/Copiar/Colar, Agrupar/Desagrupar, Trazer
 *   para a Frente/Enviar para Trás, Pincel de Formatação, Selecionar Semelhantes;
 * - `canvas` (botão direito no palco sem objeto): Colar, Colar Especial, Réguas, Guias, Adicionar Guia;
 * - `selectMenu` (Edição › Selecionar ▾): Selecionar Semelhantes em Todos os Slides.
 *
 * Agrupar/Desagrupar SOMEM quando não valem (1 objeto, nenhum grupo — `hideWhenDisabled`, E14), como no PowerPoint.
 */
import type { MenuItemDef } from '../app/menus/contrib.ts';

export const MENU_ITEMS: readonly MenuItemDef[] = [
  { menu: 'object', command: 'clipboard.cut', group: 'clipboard', order: 10 },
  { menu: 'object', command: 'clipboard.copy', group: 'clipboard', order: 11 },
  { menu: 'object', command: 'clipboard.paste', group: 'clipboard', order: 12 },
  { menu: 'object', command: 'object.group', group: 'group', order: 30, hideWhenDisabled: true },
  { menu: 'object', command: 'object.ungroup', group: 'group', order: 31, hideWhenDisabled: true },
  { menu: 'object', command: 'object.front', group: 'order', order: 40 },
  { menu: 'object', command: 'object.back', group: 'order', order: 41 },
  { menu: 'object', command: 'clipboard.formatPainter', group: 'format', order: 50 },
  { menu: 'object', command: 'select.similar', group: 'format', order: 51 },
  { menu: 'canvas', command: 'clipboard.paste', group: 'clipboard', order: 10 },
  { menu: 'canvas', command: 'clipboard.pasteSpecial', group: 'clipboard', order: 11 },
  { menu: 'canvas', command: 'view.rulers', group: 'guides', order: 60 },
  { menu: 'canvas', command: 'view.guides', group: 'guides', order: 61 },
  { menu: 'canvas', command: 'guides.addVertical', group: 'guides', order: 62 },
  { menu: 'canvas', command: 'guides.addHorizontal', group: 'guides', order: 63 },
  { menu: 'selectMenu', command: 'select.similar', group: 'similar', order: 10 },
];
