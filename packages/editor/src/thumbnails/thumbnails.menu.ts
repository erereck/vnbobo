/**
 * Menus de contexto da faixa de miniaturas e dos cabeçalhos de seção (dono: E04). Itens = comandos
 * de interface; o desenho do menu é do E03 (`app/menus/`). As linhas da faixa e da Classificação
 * de Slides marcam o alvo do botão direito com `data-menu="thumbnails"` (+ `data-slide`) e os
 * cabeçalhos com `data-menu="section"` (+ `data-section="<capítulo>/<seção>"`); o botão direito
 * num slide fora da seleção seleciona só ele (como o PowerPoint) e num cabeçalho torna a seção a
 * "atual" do menu Seção. "Nova Fala" (Fala v0/F5) já tem o lugar reservado.
 */
import type { MenuItemDef } from '../app/menus/contrib.ts';

export const MENU_ITEMS: readonly MenuItemDef[] = [
  { menu: 'thumbnails', command: 'clipboard.cut', group: 'clipboard', order: 10 },
  { menu: 'thumbnails', command: 'clipboard.copy', group: 'clipboard', order: 11 },
  { menu: 'thumbnails', command: 'clipboard.paste', group: 'clipboard', order: 12 },
  { menu: 'thumbnails', command: 'slide.new', group: 'slides', order: 20 },
  { menu: 'thumbnails', command: 'speech.newLine', group: 'slides', order: 21 },
  { menu: 'thumbnails', command: 'slide.duplicate', group: 'slides', order: 22 },
  { menu: 'thumbnails', command: 'slide.delete', group: 'slides', order: 23 },
  { menu: 'thumbnails', command: 'slide.deleteTo', group: 'slides', order: 24 },
  { menu: 'thumbnails', command: 'slide.rename', group: 'name', order: 26 },
  { menu: 'thumbnails', command: 'section.add', group: 'sections', order: 30 },
  { menu: 'thumbnails', command: 'chapter.new', group: 'sections', order: 29.9 },
  { menu: 'thumbnails', command: 'slide.moveUp', group: 'move', order: 35 },
  { menu: 'thumbnails', command: 'slide.moveDown', group: 'move', order: 36 },
  { menu: 'thumbnails', command: 'slide.toggleHidden', group: 'hide', order: 40 },
  { menu: 'section', command: 'section.add', group: 'sections', order: 10 },
  { menu: 'section', command: 'section.rename', group: 'sections', order: 11 },
  { menu: 'section', command: 'section.remove', group: 'remove', order: 20 },
  { menu: 'section', command: 'section.removeWithSlides', group: 'remove', order: 21 },
  { menu: 'section', command: 'section.moveUp', group: 'move', order: 30 },
  { menu: 'section', command: 'section.moveDown', group: 'move', order: 31 },
  { menu: 'section', command: 'chapter.new', group: 'chapters', order: 33 },
  { menu: 'section', command: 'chapter.rename', group: 'chapters', order: 34 },
  { menu: 'section', command: 'section.collapseAll', group: 'view', order: 40 },
  { menu: 'section', command: 'section.expandAll', group: 'view', order: 41 },
];
