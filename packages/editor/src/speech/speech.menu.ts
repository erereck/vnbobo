/**
 * Menu de contexto do OBJETO (dono: E15): "Marcar como Caixa de Fala" e "Marcar como Nome do
 * Falante" — nos jogos importados (sem `role`), a forma marcada vira a referência do "semelhante"
 * para a aba Fala, o Falante e a Nova Fala. A Nova Fala já está no menu das miniaturas (E04).
 *
 * Só numa forma de TEXTO e que não é botão (com link, o objeto é botão — E14: no menu de uma forma
 * eram itens que não valiam e o menu rolava no laptop).
 */
import type { MenuItemDef } from '../app/menus/contrib.ts';

export const MENU_ITEMS: readonly MenuItemDef[] = [
  {
    menu: 'object',
    command: 'speech.markDialogue',
    group: 'speech',
    order: 25,
    hideWhenDisabled: true,
    hideWhen: 'link.edit',
  },
  {
    menu: 'object',
    command: 'speech.markSpeaker',
    group: 'speech',
    order: 26,
    hideWhenDisabled: true,
    hideWhen: 'link.edit',
  },
];
