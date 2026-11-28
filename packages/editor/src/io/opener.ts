/**
 * ABRIR uma fonte qualquer na janela do editor (Abrir pasta…, Recentes, Novo projeto, Salvar como,
 * o gancho `__vnboboEditor.openDirectory` dos testes no Edge) e FECHAR — com a pergunta "Salvar
 * alterações?" do E02 antes (`confirmSwitch`).
 *
 * A janela (App, E03) guarda a fonte do projeto aberto e registra o abridor dela (`registerAppOpener`,
 * o pedido do E02 atendido pelo E03). Três caminhos, nesta ordem (2 e 3 = reserva, sem a janela):
 * 1. a janela deu um abridor (`registerAppOpener` — o caminho de sempre no app);
 * 2. a tela inicial/Backstage está montada → `onOpen` com uma fonte ENTREGUE (`handoffSource`): o App
 *    abre pelo caminho de sempre (troca a fonte, fecha o Backstage, instala as fontes);
 * 3. a janela guarda uma fonte TROCÁVEL (toda fonte que o App recebe vem de `createDevSource`) → a
 *    abertura troca o ALVO dela no `beforeOpen` (as URLs de imagem seguem o documento novo).
 */
import type { SlideId } from '@vnbobo/format';
import type { EditorStore } from '../doc/store.ts';
import { installProjectFonts } from './assets.ts';
import { handoffSource, type DevRoot } from './dev-source.ts';
import { openProjectInto, type OpenReport } from './open.ts';
import { confirmSwitch, endSession, sessionOf, skipNextConfirm } from './session.ts';
import type { ProjectSource } from './source.ts';
import { isSwitchable } from './switchable.ts';

export interface OpenTarget {
  focusSlide?: SlideId;
  focusChapter?: string;
  /** "Salvar alterações?" já foi perguntado (ex.: ANTES de criar a pasta de um projeto novo). */
  confirmed?: boolean;
}

/** O pedido que a tela inicial entrega ao App (`onOpen`). */
export interface DevOpenRequest {
  root: DevRoot;
  id: string;
  chapter?: string;
  /** A fonte em si (o App usa quando souber; até lá vai pelo `id` entregue). */
  source?: ProjectSource;
}

export type AppOpener = (source: ProjectSource, opts: OpenTarget) => Promise<OpenReport>;

const appOpeners = new WeakMap<EditorStore, AppOpener>();
const bridges = new WeakMap<EditorStore, (req: DevOpenRequest) => void>();

/** A janela registra o abridor dela (caminho definitivo — pedido ao E03). */
export function registerAppOpener(store: EditorStore, open: AppOpener): () => void {
  appOpeners.set(store, open);
  return () => {
    if (appOpeners.get(store) === open) appOpeners.delete(store);
  };
}

/** A tela inicial/Backstage registra o `onOpen` dela enquanto está montada. */
export function registerOpenBridge(store: EditorStore, onOpen: (req: DevOpenRequest) => void): () => void {
  bridges.set(store, onOpen);
  return () => {
    if (bridges.get(store) === onOpen) bridges.delete(store);
  };
}

/** Pedido do `onOpen` para uma fonte qualquer (entregue por `handoffSource`). */
export function requestFor(source: ProjectSource, opts: OpenTarget = {}): DevOpenRequest {
  return {
    root: 'local',
    id: handoffSource(source),
    source,
    ...(opts.focusChapter ? { chapter: opts.focusChapter } : {}),
  };
}

function hook(): { opened?: unknown } | null {
  return ((globalThis as { __vnboboEditor?: { opened?: unknown } }).__vnboboEditor ?? null) as {
    opened?: unknown;
  } | null;
}

/**
 * Abre `source` na janela. Pergunta "Salvar alterações?" ANTES (cancelar = nada muda). Devolve o
 * relatório quando dá para esperar a abertura (caminhos 1 e 3) ou `'started'` (caminho 2).
 */
export async function openInEditor(
  store: EditorStore,
  envSource: ProjectSource | null,
  source: ProjectSource,
  opts: OpenTarget = {},
): Promise<OpenReport | 'started' | 'cancelled' | 'unavailable'> {
  if (!opts.confirmed && !(await confirmSwitch(store, 'abrir outro projeto'))) return 'cancelled';
  const app = appOpeners.get(store);
  if (app) return app(source, opts);
  const bridge = bridges.get(store);
  if (bridge) {
    skipNextConfirm(store);
    bridge(requestFor(source, opts));
    return 'started';
  }
  if (isSwitchable(envSource)) {
    envSource.stage(source);
    let committed = false;
    const report = await openProjectInto(store, envSource, {
      ...opts,
      confirm: false,
      beforeOpen: () => {
        envSource.commit();
        committed = true;
        void installProjectFonts(envSource).catch(() => undefined);
      },
    });
    if (!committed) envSource.rollback();
    const h = hook();
    if (h && !report.cancelled) h.opened = report;
    return report;
  }
  return 'unavailable';
}

/** Fecha o projeto (Arquivo › Fechar): pergunta se grava; a janela volta à tela inicial. */
export async function closeProject(store: EditorStore): Promise<boolean> {
  if (!(await confirmSwitch(store, 'fechar o projeto'))) return false;
  store.getState().close();
  endSession(store);
  return true;
}

/** A fonte ativa da sessão (a que a gravação usa). */
export function activeSource(store: EditorStore): ProjectSource | null {
  return sessionOf(store).source;
}
