/**
 * Itens dos COMPONENTES nos menus de contexto (o desenho é do E03; dono dos itens: L07):
 *
 * - no OBJETO, como o SmartArt do PowerPoint: **Editar Componente…** e **Converter em Formas** — só aparecem num
 *   componente (`hideWhenDisabled`: o menu de uma forma comum não cresce — o teto de 18 itens do E14);
 * - no OBJETO, **Cor do Texto…** num Rótulo de Variável/Campo de Texto (a pendência do E14 "cor no menu");
 * - no PALCO (botão direito no slide vazio), **Escolha…** — "Criar escolha" num slide sem botões, ao lado de "Ao
 *   Entrar/Sair do Slide" (o comando "Escolhas" de hoje é da L06: Pedido 1 da L07).
 */
import type { MenuItemDef } from '../../app/menus/contrib.ts';

export const MENU_ITEMS: readonly MenuItemDef[] = [
  { menu: 'object', command: 'component.edit', group: 'component', order: 44, hideWhenDisabled: true },
  { menu: 'object', command: 'component.convert', group: 'component', order: 44.1, hideWhenDisabled: true },
  { menu: 'object', command: 'component.textColor', group: 'component', order: 44.2, hideWhenDisabled: true },
  { menu: 'canvas', command: 'component.new.choice', group: 'game', order: 81 },
];
