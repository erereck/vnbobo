/**
 * Entrada do app. Parâmetros de URL (contrato com o e2e e com links de atalho):
 *   ?project=local/subteste | fixture/minimal   abre pelo servidor local
 *   &chapter=ep3                                 começa no início do capítulo
 *   &slide=ep3.s2680                             começa neste slide
 *   ?project=nav/minha-novela                    (W20, editor como site) projeto deste navegador; a URL acompanha
 *                                                o projeto aberto (`history.replaceState`): recarregar reabre
 */
import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import { App, type InitialOpen } from './app/App.tsx';
import { DesktopNotice } from './app/DesktopNotice.tsx';
import { createEditorStore } from './doc/store.ts';
import { createDevSource, type DevRoot } from './io/dev-source.ts';
import type { OpenReport } from './io/open.ts';
import { ribbonRenders } from './ribbon/Ribbon.tsx';
import { hasServer } from './app/host.ts';
import { browserIdOf, openBrowserProject } from './io/browser-projects.ts';
import { installStaleGuard } from './io/stale.ts';
import { sessionOf } from './io/session.ts';
import { isSwitchable } from './io/switchable.ts';
import type { EditorStore } from './doc/store.ts';

/** W20: o ID de `?project=nav/<id>` (projeto deste navegador), ou `null`. */
export function browserIdFromUrl(search: string): string | null {
  const m = /^nav\/([a-z0-9][a-z0-9_-]*)$/.exec(new URLSearchParams(search).get('project') ?? '');
  return m ? (m[1] as string) : null;
}

/**
 * W20: a URL acompanha o projeto deste navegador aberto (`?project=nav/<id>`) — recarregar a página reabre o mesmo
 * projeto; outro projeto (ou nenhum) tira o parâmetro. Sem entrada no histórico (`replaceState`).
 */
export function syncProjectParam(store: EditorStore, loc: Pick<Location, 'href'> = location): string {
  const src = sessionOf(store).source;
  const real = src && isSwitchable(src) ? src.target : src;
  const id = store.getState().doc ? browserIdOf(real) : null;
  const u = new URL(loc.href);
  const cur = u.searchParams.get('project');
  const want = id ? `nav/${id}` : null;
  if (cur === want && !u.searchParams.has('slide') && !u.searchParams.has('chapter')) return u.href;
  u.searchParams.delete('project');
  u.searchParams.delete('slide');
  u.searchParams.delete('chapter');
  const rest = u.searchParams.toString();
  u.search = want ? `?project=${want}${rest ? `&${rest}` : ''}` : rest ? `?${rest}` : '';
  if (typeof history !== 'undefined') history.replaceState(history.state, '', u.href);
  return u.href;
}

export function initialFromUrl(search: string): InitialOpen | undefined {
  // W20: no editor como site não há servidor (`local/…`, `fixture/…` seriam 404)
  if (!hasServer()) return undefined;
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

/** W20: o `?project=nav/<id>` vira a abertura inicial (a pasta do OPFS é procurada antes de montar a janela). */
async function initialBrowserOpen(search: string): Promise<{ initial?: InitialOpen; missing?: string }> {
  const id = hasServer() ? null : browserIdFromUrl(search);
  if (!id) return {};
  const source = await openBrowserProject(id).catch(() => null);
  if (!source) return { missing: id };
  const q = new URLSearchParams(search);
  const slide = q.get('slide');
  const chapter = q.get('chapter');
  return {
    initial: { source, ...(slide ? { focusSlide: slide } : {}), ...(chapter ? { focusChapter: chapter } : {}) },
  };
}

const el = typeof document !== 'undefined' ? document.getElementById('root') : null;
if (el) void boot(el);

async function boot(el: HTMLElement): Promise<void> {
  document.documentElement.style.height = '100%';
  document.body.style.height = '100%';
  document.body.style.margin = '0';
  el.style.height = '100%';
  const fromNav = await initialBrowserOpen(location.search);
  const initial = fromNav.initial ?? initialFromUrl(location.search);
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
      <DesktopNotice enabled={!hasServer()}>
        <App
          store={store}
          {...(initial ? { initial } : {})}
          onOpened={(r) => {
            hook.opened = r;
            if (!hasServer()) syncProjectParam(store);
          }}
        />
      </DesktopNotice>
    </StrictMode>,
  );
  installStaleGuard((t) => store.getState().notify('warning', t));
  if (!hasServer()) {
    // fechou o projeto: o parâmetro sai da URL (recarregar não reabre um projeto fechado)
    store.subscribe((s, p) => {
      if (p.doc && !s.doc) syncProjectParam(store);
    });
    if (fromNav.missing) {
      syncProjectParam(store);
      const id = fromNav.missing;
      // depois de a tela inicial montar (a faixa de mensagens do Arquivo mostra o que chega depois dela)
      setTimeout(() => store.getState().notify('warning', `O projeto "${id}" não existe mais neste navegador.`), 300);
    }
  }
}
