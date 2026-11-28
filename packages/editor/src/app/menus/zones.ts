/**
 * Onde o botão direito (ou Shift+F10 / tecla Menu) abre QUAL menu de contexto (docs/EDITOR.md
 * §4.4). Explícito: o elemento (ou um ancestral) com `data-menu="<MenuId>"` — cada tarefa marca o
 * seu componente assim. Enquanto não marca, as regiões que já existem são reconhecidas pelo
 * `data-testid`: miniaturas (slide → `thumbnails`; cabeçalho de seção → `section`), palco (objeto
 * selecionado → `object`; senão `canvas`), Painel de Seleção, Painel de Animação.
 */
import type { EditorStore } from '../../doc/store.ts';
import type { MenuId } from './contrib.ts';

const MENU_IDS: ReadonlySet<string> = new Set<MenuId>([
  'canvas',
  'object',
  'thumbnails',
  'section',
  'selectionPane',
  'animationPane',
]);

export interface MenuZone {
  menu: MenuId;
  /** Slide clicado nas miniaturas (vira a seleção se ainda não estiver nela, como no PowerPoint). */
  slide?: string;
}

/** O menu do ponto clicado (`null` = nenhum: o navegador fica com o botão direito). */
export function menuZoneAt(target: EventTarget | null, store: EditorStore): MenuZone | null {
  const el = target as Element | null;
  if (!el || typeof el.closest !== 'function') return null;
  const marked = el.closest('[data-menu]');
  const explicit = marked?.getAttribute('data-menu');
  if (explicit && MENU_IDS.has(explicit)) {
    // a miniatura marcada (`data-menu` + `data-slide`) leva o slide junto
    const slide = explicit === 'thumbnails' ? marked?.closest('[data-slide]')?.getAttribute('data-slide') : null;
    return { menu: explicit as MenuId, ...(slide ? { slide } : {}) };
  }
  if (el.closest('[data-testid="thumbnails"]')) {
    const slide = el.closest('[data-slide]')?.getAttribute('data-slide');
    if (slide) return { menu: 'thumbnails', slide };
    if (el.closest('[aria-expanded]')) return { menu: 'section' };
    return { menu: 'thumbnails' };
  }
  if (el.closest('[data-testid="slide-canvas"]')) {
    return { menu: store.getState().selection.objects.length ? 'object' : 'canvas' };
  }
  if (el.closest('[data-testid="selection-pane"]')) return { menu: 'selectionPane' };
  if (el.closest('[data-testid="animation-pane"]')) return { menu: 'animationPane' };
  return null;
}

/** Prepara a seleção para o menu (botão direito numa miniatura NÃO selecionada a seleciona). */
export function prepareZone(zone: MenuZone, store: EditorStore): void {
  const st = store.getState();
  if (zone.menu === 'thumbnails' || zone.menu === 'section') st.setView({ focus: 'slides' });
  if (zone.slide && !st.selection.slides.includes(zone.slide)) {
    st.select({ slide: zone.slide, slides: [zone.slide] });
  }
  if (zone.menu === 'object' || zone.menu === 'canvas') st.setView({ focus: 'canvas' });
}
