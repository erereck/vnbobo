/**
 * Itens do E08 nos menus de contexto (botão direito): no objeto, "Formatar…", "Alterar Imagem…",
 * "Definir como Plano de Fundo" e "Reproduzir em Segundo Plano"; no palco sem seleção, "Formatar
 * Plano de Fundo…" (como o PowerPoint). Cada item é um `UiCommand` (habilitado/rótulo vêm dele). Os de
 * imagem/áudio SOMEM numa forma (`hideWhenDisabled`, E14), como no PowerPoint.
 */
import type { MenuItemDef } from '../app/menus/contrib.ts';

export const MENU_ITEMS: readonly MenuItemDef[] = [
  { menu: 'object', command: 'picture.change', group: 'picture', order: 60, hideWhenDisabled: true },
  { menu: 'object', command: 'picture.setAsBackground', group: 'picture', order: 61, hideWhenDisabled: true },
  { menu: 'object', command: 'playback.background', group: 'picture', order: 62, hideWhenDisabled: true },
  { menu: 'object', command: 'format.object', group: 'format', order: 90 },
  { menu: 'canvas', command: 'design.background', group: 'format', order: 90 },
];
