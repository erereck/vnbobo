/**
 * O servidor do VNbobo CAIU com o projeto aberto (W17, ROB-06): a janela preta do `VNbobo.cmd` (ou o terminal do
 * `npm run editor`) foi fechada. Antes nada avisava, e as imagens que falharam nesse tempo (palco e miniaturas — as
 * miniaturas guardadas no cache voltavam como estavam) continuavam quebradas depois que o servidor voltava.
 *
 * - Uma imagem do servidor (`/__vnbobo/…`) que falha, ou uma gravação que falha sem resposta, faz uma conferência
 *   (`GET /__vnbobo/api/projects`): sem resposta = fora do ar → aviso na barra (com o que fazer) e conferências a cada
 *   `pollMs`;
 * - quando ele responde de novo: o aviso sai, a barra diz "voltou", o cache de miniaturas é esvaziado (elas se
 *   desenham de novo) e as imagens quebradas na tela são pedidas de novo.
 *
 * Só começa a conferir quando algo do servidor falhou (um editor sem servidor — pasta do computador num site
 * estático — nunca é acusado de "VNbobo fechado").
 */
import type { EditorStore } from '../doc/store.ts';
import { thumbCache } from '../thumbnails/thumb-cache.ts';
import { DEV_API } from './dev-source.ts';
import { SERVER_DOWN_TEXT } from './errors.ts';
import { serverFetch } from '../app/host.ts';

export interface ServerWatchOptions {
  fetcher?: typeof fetch;
  /** Intervalo das conferências com o servidor fora (padrão 3 s). */
  pollMs?: number;
  doc?: Document | null;
}

export interface ServerWatch {
  /** Algo do servidor falhou: confere se ele está de pé (não repete enquanto confere). */
  probe(): Promise<boolean>;
  /** O servidor está fora (pela última conferência)? */
  readonly down: boolean;
  dispose(): void;
}

const watches = new WeakMap<EditorStore, ServerWatch>();

/** O vigia do servidor deste store (o instalado pela sobreposição), ou `null`. */
export function serverWatchOf(store: EditorStore): ServerWatch | null {
  return watches.get(store) ?? null;
}

const fromServer = (src: string): boolean => src.includes(`${DEV_API}/`);

/** As imagens do servidor que falharam (carregadas sem pixels) pedem de novo. */
export function retryBrokenImages(doc: Document | null | undefined): number {
  if (!doc) return 0;
  let n = 0;
  for (const img of doc.querySelectorAll('img')) {
    const src = img.getAttribute('src') ?? '';
    if (!fromServer(src) || !img.complete || img.naturalWidth > 0) continue;
    img.removeAttribute('src');
    img.setAttribute('src', src);
    n++;
  }
  return n;
}

export function installServerWatch(store: EditorStore, opts: ServerWatchOptions = {}): ServerWatch {
  const doc = opts.doc === undefined ? (globalThis.document ?? null) : opts.doc;
  const fetcher = opts.fetcher ?? serverFetch;
  const pollMs = opts.pollMs ?? 3000;
  let down = false;
  let checking: Promise<boolean> | null = null;
  let timer: ReturnType<typeof setInterval> | null = null;
  let disposed = false;
  let notice: number | null = null;

  const alive = async (): Promise<boolean> => {
    try {
      const r = await fetcher(`${DEV_API}/api/projects`, { cache: 'no-store' });
      return r.status > 0;
    } catch {
      return false;
    }
  };

  const back = (): void => {
    down = false;
    if (timer !== null) clearInterval(timer);
    timer = null;
    const st = store.getState();
    if (notice !== null) st.dismiss(notice);
    notice = null;
    // as miniaturas guardadas com a imagem quebrada se desenham de novo; as da tela pedem a imagem de novo
    thumbCache.clear();
    retryBrokenImages(doc);
    st.notify('info', 'O VNbobo voltou a responder: as imagens foram recarregadas.');
  };

  const poll = (): void => {
    if (timer !== null || disposed) return;
    timer = setInterval(() => {
      void alive().then((ok) => {
        if (ok && down && !disposed) back();
      });
    }, pollMs);
  };

  const watch: ServerWatch = {
    get down() {
      return down;
    },
    probe() {
      if (disposed) return Promise.resolve(true);
      if (down) return Promise.resolve(false);
      checking ??= alive().then((ok) => {
        checking = null;
        if (!ok && !down && !disposed) {
          down = true;
          store.getState().notify('warning', SERVER_DOWN_TEXT);
          notice =
            store.getState().messages.findLast((m) => m.level === 'warning' && m.text.includes(SERVER_DOWN_TEXT))?.id ??
            null;
          poll();
        }
        return ok;
      });
      return checking;
    },
    dispose() {
      disposed = true;
      if (timer !== null) clearInterval(timer);
      timer = null;
      doc?.removeEventListener('error', onError, true);
      if (watches.get(store) === watch) watches.delete(store);
    },
  };

  // `error` das imagens não sobe (bolha): pela captura no documento
  const onError = (e: Event): void => {
    const t = e.target as { tagName?: string; getAttribute?: (n: string) => string | null } | null;
    if (t?.tagName !== 'IMG' || !fromServer(t.getAttribute?.('src') ?? '')) return;
    void watch.probe();
  };
  doc?.addEventListener('error', onError, true);
  watches.set(store, watch);
  return watch;
}
