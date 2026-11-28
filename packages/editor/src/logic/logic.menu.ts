/**
 * Itens da L06 nos MENUS DE CONTEXTO (o desenho é do E03): na MINIATURA (e na Classificação de Slides), ao lado de
 * Ocultar Slide, **Mostrar na sequência só quando…** e **Minigame deste Slide…**. Cada item é um `UiCommand` de
 * `commands-ui/logic.commands.ts`.
 *
 * O menu do OBJETO não ganha item: o caminho de referência (PLANO_F6 Anexo A.3) é Formatar Forma… › Tamanho e
 * Propriedades › Lógica, e o menu de uma forma de texto tem teto de altura (≤ 18 itens no laptop — E14); o comando
 * "Visível quando…" (`logic.objectConditions`) continua na Pesquisar comandos.
 */
import type { MenuItemDef } from '../app/menus/contrib.ts';

export const MENU_ITEMS: readonly MenuItemDef[] = [
  { menu: 'thumbnails', command: 'slide.showWhen', group: 'hide', order: 41 },
  { menu: 'thumbnails', command: 'game.slideModule', group: 'hide', order: 42 },
];
