/**
 * Contribuições aos MENUS DE CONTEXTO (botão direito — docs/EDITOR.md §4.4). Como a faixa: cada
 * tarefa entrega os itens dela num arquivo SEU `src/<área>/<nome>.menu.ts` exportando
 * `MENU_ITEMS` (recolhido por `import.meta.glob`); o item aponta para um `UiCommand` pelo ID
 * (habilitado/marcado/atalho/rótulo vêm do comando). O E03 desenha os menus (`app/menus/`) e
 * ninguém edita um arquivo central para acrescentar item.
 */

/**
 * Onde o menu abre. Além dos menus de contexto, os menus SUSPENSOS de controles da faixa que
 * aceitam itens de outras tarefas: `rotateMenu` (Organizar › Girar ▾) e `selectMenu` (Edição ›
 * Selecionar ▾ — "Selecionar Semelhantes em Todos os Slides" do E06), desenhados pelo E05
 * (`canvas/canvas.ribbon.tsx`).
 */
export type MenuId =
  'canvas' | 'object' | 'thumbnails' | 'section' | 'selectionPane' | 'animationPane' | 'rotateMenu' | 'selectMenu';

export interface MenuItemDef {
  menu: MenuId;
  /** `UiCommand.id`. */
  command: string;
  /** Grupo (separadores entre grupos, na ordem de `order` do 1º item de cada um). */
  group: string;
  /** Ordem dentro do menu (menor primeiro). */
  order: number;
  /**
   * Some (em vez de esmaecer) quando o comando está desabilitado: o item que não vale para o TIPO do objeto —
   * Alterar Imagem numa forma, Desagrupar sem grupo, Marcar como Caixa de Fala num botão —, como no PowerPoint
   * (E14: o menu de uma forma tinha 24 itens e rolava num laptop de 1366 × 768).
   */
  hideWhenDisabled?: boolean;
  /** Some quando ESTE outro comando está habilitado ("Link" dá lugar a "Editar Link…" quando já há link). */
  hideWhen?: string;
}

export interface MenuItemsModule {
  MENU_ITEMS: readonly MenuItemDef[];
}

/** Itens de um menu, ordenados, de todas as tarefas (`src/**\/*.menu.ts`). */
export function menuItems(menu: MenuId): MenuItemDef[] {
  const modules = import.meta.glob<MenuItemsModule>('../../**/*.menu.ts', { eager: true });
  return Object.values(modules)
    .flatMap((m) => m.MENU_ITEMS)
    .filter((i) => i.menu === menu)
    .sort((a, b) => a.order - b.order || a.command.localeCompare(b.command));
}
