/**
 * Menus de contexto do SLIDE VINCULADO (V02): nas miniaturas, Novo passo de movimento, Duplicar fala
 * (continua vinculada), Duplicar como slide comum, Desvincular, Desvincular só a herança e Excluir base de
 * falas… (escolher a fala que toma o lugar); no objeto, Restaurar herança. Somem quando não valem (slide comum, objeto sem mudança nesta fala) — o menu de um
 * projeto sem a F5 fica como era.
 */
import type { MenuItemDef } from '../app/menus/contrib.ts';

export const MENU_ITEMS: readonly MenuItemDef[] = [
  { menu: 'thumbnails', command: 'speech.newStep', group: 'slides', order: 21.5, hideWhenDisabled: true },
  { menu: 'thumbnails', command: 'link.duplicateLine', group: 'inheritance', order: 27, hideWhenDisabled: true },
  { menu: 'thumbnails', command: 'link.duplicatePlain', group: 'inheritance', order: 28, hideWhenDisabled: true },
  { menu: 'thumbnails', command: 'link.unlink', group: 'inheritance', order: 29, hideWhenDisabled: true },
  { menu: 'thumbnails', command: 'link.unlinkInheritance', group: 'inheritance', order: 29.5, hideWhenDisabled: true },
  { menu: 'thumbnails', command: 'link.deleteBase', group: 'inheritance', order: 29.8, hideWhenDisabled: true },
  { menu: 'object', command: 'link.restore', group: 'inheritance', order: 35, hideWhenDisabled: true },
];
