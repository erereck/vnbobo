/**
 * Itens do HUD DO CAPÍTULO nos MENUS DE CONTEXTO (dono: L08; o desenho é do E03):
 *
 * - na MINIATURA (e na Classificação de Slides), ao lado de Ocultar Slide: **Ocultar o HUD do capítulo** — só quando o
 *   capítulo tem HUD (some nos outros: o menu da miniatura não cresce à toa);
 * - no OBJETO que vem de um layout de jogo e é um Contador/Barra/Rótulo de Variável: **Mover para o HUD** (some nos
 *   outros — o teto de altura do menu de uma forma, E14).
 */
import type { MenuItemDef } from '../app/menus/contrib.ts';

export const MENU_ITEMS: readonly MenuItemDef[] = [
  { menu: 'thumbnails', command: 'slide.hideHud', group: 'hide', order: 43, hideWhenDisabled: true },
  { menu: 'object', command: 'hud.moveToHud', group: 'layout', order: 38, hideWhenDisabled: true },
];
