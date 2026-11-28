/**
 * Entrada do app. Parâmetros de URL (contrato com o e2e e com links de atalho):
 *   ?project=local/subteste | fixture/minimal   abre pelo servidor local
 *   &chapter=ep3                                 começa no início do capítulo
 *   &slide=ep3.s2680                             começa neste slide
 */
import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import { App, type InitialOpen } from './app/App.tsx';
import { createEditorStore } from './doc/store.ts';
import { createDevSource, type DevRoot } from './io/dev-source.ts';
import type { OpenReport } from './io/open.ts';
import { ribbonRenders } from './ribbon/Ribbon.tsx';

export function initialFromUrl(search: string): InitialOpen | undefined {
  const q = new URLSearchParams(search);
  const project = q.get('project');
  const m = project ? /^(local|fixture)\/([a-z0-9][a-z0-9_-]*)$/.exec(project) : null;
  if (!m) return undefined;
  const slide = q.get('slide');
  const chapter = q.get('chapter');
  return {
    source: createDevSource(m[1] as DevRoot, m[2] as string),
    ...(slide ? { focusSlide: slide } : {}),
    ...(chapter ? { focusChapter: chapter } : {}),
  };
}

const el = document.getElementById('root');
if (el) {
  document.documentElement.style.height = '100%';
  document.body.style.height = '100%';
  document.body.style.margin = '0';
  el.style.height = '100%';
  const initial = initialFromUrl(location.search);
  const store = createEditorStore();
  // gancho de teste (e2e no Edge): o store, o relatório da abertura e o contador de renderizações
  // da faixa (E03: trocar de slide re-renderiza a faixa ≤ 1 vez)
  const hook: { store: typeof store; opened: OpenReport | null; ribbonRenders: typeof ribbonRenders } = {
    store,
    opened: null,
    ribbonRenders,
  };
  (window as unknown as { __vnboboEditor: typeof hook }).__vnboboEditor = hook;
  createRoot(el).render(
    <StrictMode>
      <App store={store} {...(initial ? { initial } : {})} onOpened={(r) => (hook.opened = r)} />
    </StrictMode>,
  );
}
