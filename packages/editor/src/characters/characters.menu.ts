/**
 * Menus de contexto de PERSONAGENS (dono: V04): nas miniaturas, **Falante…**, **Expressão da fala…** e **Criar
 * personagem a partir desta fala**; no objeto, **Trocar pose…** (sprite de personagem), **Expressão da fala…**
 * (um objeto do kit da fala: a caixa, o nome, o retrato…) e **Criar personagem a partir desta fala** (a etiqueta
 * do nome ou o retrato selecionados). Somem quando não valem (slide sem fala, objeto comum).
 */
import type { MenuItemDef } from '../app/menus/contrib.ts';

export const MENU_ITEMS: readonly MenuItemDef[] = [
  { menu: 'thumbnails', command: 'character.assign', group: 'characters', order: 30.5, hideWhenDisabled: true },
  { menu: 'thumbnails', command: 'character.expression', group: 'characters', order: 30.55, hideWhenDisabled: true },
  { menu: 'thumbnails', command: 'character.fromLine', group: 'characters', order: 30.6, hideWhenDisabled: true },
  { menu: 'object', command: 'character.pose', group: 'characters', order: 36, hideWhenDisabled: true },
  { menu: 'object', command: 'character.expression', group: 'characters', order: 36.2, hideWhenDisabled: true },
  {
    menu: 'object',
    command: 'character.fromLine',
    group: 'characters',
    order: 36.5,
    hideWhenDisabled: true,
    hideWhen: 'link.edit',
  },
];
