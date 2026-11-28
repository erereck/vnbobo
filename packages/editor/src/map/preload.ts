/**
 * PRÉ-CARGA das imagens que um clique no Mapa do Jogo vai pedir ao palco (W16 — pendência da L09, critério (c): o
 * palco tem "buffer duplo" — `canvas/host.ts` — e só MOSTRA um slide nunca visto quando as imagens dele ficam prontas;
 * no clique num bloco isso levava ~0,1–0,5 s). Antes do clique, as imagens do 1º slide dos blocos PROVÁVEIS são
 * baixadas e decodificadas (`HTMLImageElement.decode()`) e ficam seguras na memória (as mais recentes), com as MESMAS
 * URLs que o palco pede (o mesmo `AssetResolver` do editor): o `<img>` do palco acha o recurso pronto no cache da página.
 *
 * Os blocos prováveis, em 3 filas com prioridade (cada pedido novo de uma fila SUBSTITUI o que ela ainda não começou):
 *   1. `hover` — o bloco em que o ponteiro entrou (o clique costuma vir logo depois);
 *   2. `neighbors` — os blocos LIGADOS ao selecionado (as setas do teclado e o próximo clique pela ligação);
 *   3. `visible` — os blocos à vista, do centro para fora, com o mapa parado (fora da vista de longe).
 *
 * A pré-carga NUNCA disputa com o clique: `focus(slide)` (o slide que o palco vai mostrar agora) CANCELA as cargas em
 * andamento que não são dele (o navegador larga o pedido — conexão e servidor livres para o palco; o servidor do editor
 * converte cada variante com o sharp, 3 por vez) e segura as filas `neighbors`/`visible` por `yieldMs`. Medido no Edge
 * (W16): sem isso, um clique logo depois de abrir o mapa esperava atrás das conversões da pré-carga (até 3,5 s no Salve).
 *
 * Só VISÃO: nada aqui mexe no documento nem no store. Puro (sem React); o carregador é injetável (testes).
 */
import { collectImageRefs, forEachObject, type Slide, type SlideId } from '@vnbobo/format';
import type { AssetResolver } from '@vnbobo/render';

export const MAP_PRELOAD = {
  /** Imagens prontas seguras na memória (as usadas mais recentemente); as outras ficam com o cache do navegador. */
  maxImages: 48,
  /** Imagens baixando/decodificando ao mesmo tempo (o palco e as miniaturas ficam com as outras conexões). */
  concurrency: 2,
  /** Blocos ligados ao selecionado. */
  neighbors: 6,
  /** Blocos à vista (os mais perto do centro). */
  visible: 8,
  /** Espera depois de o mapa parar (arrastar/rodinha) antes de pré-carregar os blocos à vista. */
  settleMs: 400,
  /** Depois de um clique/tecla (`focus`), o palco tem a vez: `neighbors`/`visible` esperam isto. */
  yieldMs: 600,
} as const;

/**
 * As URLs das imagens que o palco pede para mostrar este slide (fundo, objetos, preenchimentos, pôsteres, os rasters
 * de forma/grupo), sem repetir. `displayPt` não vai: os resolvedores do editor não o usam para escolher a URL.
 */
export function slideImageUrls(slide: Slide, assets: Pick<AssetResolver, 'imageUrl'>): string[] {
  const out = new Set<string>();
  for (const ref of collectImageRefs(slide)) out.add(assets.imageUrl(ref));
  forEachObject(slide.objects, (o) => {
    if ((o.kind === 'shape' || o.kind === 'group') && o.raster) out.add(assets.imageUrl({ asset: o.raster.asset }));
  });
  out.delete('');
  return [...out];
}

export type PreloadGroup = 'hover' | 'neighbors' | 'visible';
const ORDER: readonly PreloadGroup[] = ['hover', 'neighbors', 'visible'];

export interface PreloadStats {
  /** URLs pedidas (sem repetir as já prontas ou em andamento). */
  requested: number;
  loaded: number;
  failed: number;
  /** Cargas canceladas por um `focus` (não contam como falha: um pedido seguinte as refaz). */
  aborted: number;
  /** Prontas soltas pelo limite (`maxImages`). */
  evicted: number;
  /** Pedidas que já estavam prontas (o clique não espera por elas). */
  hits: number;
}

export interface SlidePreloader {
  /** Pede as imagens dos slides (o 1º primeiro) na fila `group`, no lugar do que ela ainda não começou. */
  want(group: PreloadGroup, slides: readonly SlideId[]): void;
  /**
   * O palco vai mostrar `slide` AGORA (clique ou tecla): cancela as cargas em andamento que não são dele e segura
   * `neighbors`/`visible` por `yieldMs` (o `hover` continua: é o próximo clique provável).
   */
  focus(slide: SlideId): void;
  /** A URL está pronta (baixada, decodificada e segura)? */
  ready(url: string): boolean;
  readonly stats: PreloadStats;
  dispose(): void;
}

/** Carregador: baixa e decodifica; devolve o que segurar (o `<img>`); `signal` abortado = largar o pedido. */
export type ImageLoad = (url: string, signal: AbortSignal) => Promise<unknown>;

export interface PreloaderOptions {
  /** As URLs do slide (vazio = slide ainda não carregado ou sem imagem). */
  urlsOf(slide: SlideId): readonly string[];
  /** Padrão: `decodeImage`. */
  load?: ImageLoad;
  maxImages?: number;
  concurrency?: number;
  yieldMs?: number;
}

/**
 * Baixa e decodifica uma imagem fora do documento (o `<img>` volta para ser segurado). Abortar tira o `src` (o
 * navegador cancela o pedido). Sem `decode()` (ambiente de teste), espera o `load`.
 */
export function decodeImage(url: string, signal?: AbortSignal): Promise<HTMLImageElement> {
  const img = new Image();
  img.decoding = 'async';
  signal?.addEventListener('abort', () => img.removeAttribute('src'), { once: true });
  if (typeof img.decode !== 'function')
    return new Promise((done, fail) => {
      img.onload = () => done(img);
      img.onerror = () => fail(new Error(`imagem não carregou: ${url}`));
      img.src = url;
    });
  img.src = url;
  return img.decode().then(() => img);
}

export function createSlidePreloader(opts: PreloaderOptions): SlidePreloader {
  const load = opts.load ?? decodeImage;
  const max = Math.max(1, opts.maxImages ?? MAP_PRELOAD.maxImages);
  const limit = Math.max(1, opts.concurrency ?? MAP_PRELOAD.concurrency);
  const yieldMs = Math.max(0, opts.yieldMs ?? MAP_PRELOAD.yieldMs);
  const stats: PreloadStats = { requested: 0, loaded: 0, failed: 0, aborted: 0, evicted: 0, hits: 0 };
  /** Prontas, da usada há mais tempo para a mais recente (a ordem de inserção do `Map`). */
  const done = new Map<string, unknown>();
  const failed = new Set<string>();
  /** Em andamento → o controle para cancelar. */
  const running = new Map<string, AbortController>();
  const queues: Record<PreloadGroup, string[]> = { hover: [], neighbors: [], visible: [] };
  /** Até quando `neighbors`/`visible` esperam (o palco tem a vez — `focus`). */
  let heldUntil = 0;
  let holdTimer: ReturnType<typeof setTimeout> | undefined;
  let disposed = false;

  const touch = (url: string): void => {
    const v = done.get(url);
    done.delete(url);
    done.set(url, v);
  };
  const trim = (): void => {
    while (done.size > max) {
      const oldest = done.keys().next().value as string;
      done.delete(oldest);
      stats.evicted++;
    }
  };
  const next = (): string | undefined => {
    const held = performance.now() < heldUntil;
    for (const g of ORDER) {
      if (held && g !== 'hover') break;
      const q = queues[g];
      while (q.length) {
        const url = q.shift() as string;
        if (!done.has(url) && !running.has(url) && !failed.has(url)) return url;
      }
    }
    return undefined;
  };
  const pump = (): void => {
    while (!disposed && running.size < limit) {
      const url = next();
      if (url === undefined) return;
      const ctl = new AbortController();
      running.set(url, ctl);
      stats.requested++;
      let job: Promise<unknown>;
      try {
        job = load(url, ctl.signal);
      } catch (e) {
        job = Promise.reject(e);
      }
      job.then(
        (held) => {
          if (running.get(url) === ctl) running.delete(url);
          if (disposed || ctl.signal.aborted) return;
          stats.loaded++;
          done.set(url, held);
          trim();
          pump();
        },
        () => {
          if (running.get(url) === ctl) running.delete(url);
          if (disposed || ctl.signal.aborted) return;
          stats.failed++;
          failed.add(url); // não tenta de novo (o palco mostra a imagem quebrada do mesmo jeito)
          pump();
        },
      );
    }
  };

  return {
    stats,
    want(group, slides) {
      if (disposed) return;
      const urls: string[] = [];
      const seen = new Set<string>();
      for (const id of slides)
        for (const url of opts.urlsOf(id)) {
          if (seen.has(url)) continue;
          seen.add(url);
          if (done.has(url)) {
            stats.hits++;
            touch(url); // a pedida agora é a mais recente: o limite solta outra
          } else if (!running.has(url) && !failed.has(url)) urls.push(url);
        }
      queues[group] = urls;
      pump();
    },
    focus(slide) {
      if (disposed) return;
      const keep = new Set(opts.urlsOf(slide));
      for (const [url, ctl] of [...running]) {
        if (keep.has(url)) continue; // já é a imagem que o palco vai pedir: termina
        running.delete(url);
        stats.aborted++;
        ctl.abort();
      }
      heldUntil = performance.now() + yieldMs;
      clearTimeout(holdTimer);
      holdTimer = setTimeout(pump, yieldMs + 1);
      pump(); // só o `hover` anda durante a vez do palco
    },
    ready: (url) => done.has(url),
    dispose() {
      disposed = true;
      clearTimeout(holdTimer);
      for (const ctl of running.values()) ctl.abort();
      done.clear();
      running.clear();
      for (const g of ORDER) queues[g] = [];
    },
  };
}

/**
 * O pré-carregador de um COMPONENTE (o `MapView`): o de verdade nasce no 1º uso e de novo no 1º uso depois de cada
 * `dispose`. W16 (fechamento; achado do verificador da tarefa D): no `<StrictMode>` do desenvolvimento o React roda a
 * limpeza do efeito e remonta com o MESMO objeto do `useMemo` — com o `dispose` definitivo de `createSlidePreloader`,
 * a pré-carga ficava desligada depois da 1ª montagem (`npm run editor` em modo dev, roteiros `startEditor()` sem build).
 * Na produção (sem a montagem dupla) é o mesmo que `createSlidePreloader`.
 */
export function revivableSlidePreloader(opts: PreloaderOptions): SlidePreloader {
  let inner: SlidePreloader | null = null;
  const live = (): SlidePreloader => (inner ??= createSlidePreloader(opts));
  return {
    want: (group, slides) => live().want(group, slides),
    focus: (slide) => live().focus(slide),
    ready: (url) => inner?.ready(url) ?? false,
    get stats() {
      return live().stats;
    },
    dispose() {
      inner?.dispose();
      inner = null;
    },
  };
}

/** Caixa de um bloco no mapa (coordenadas do fluxo) e a vista do `@xyflow/react`. */
export interface ViewBox {
  x: number;
  y: number;
  zoom: number;
  width: number;
  height: number;
}

/**
 * Os blocos à vista (o centro do bloco dentro da área do mapa), do centro da vista para fora, no máximo `n`.
 * `pos` = canto superior esquerdo de cada bloco (o layout), `w`/`h` = o tamanho do bloco.
 */
export function visibleBlocks(
  ids: readonly SlideId[],
  pos: Readonly<Record<SlideId, { x: number; y: number }>>,
  size: { w: number; h: number },
  view: ViewBox,
  n: number,
): SlideId[] {
  const cx = view.width / 2;
  const cy = view.height / 2;
  const inView: { id: SlideId; d: number }[] = [];
  for (const id of ids) {
    const p = pos[id];
    if (!p) continue;
    const sx = (p.x + size.w / 2) * view.zoom + view.x;
    const sy = (p.y + size.h / 2) * view.zoom + view.y;
    if (sx < 0 || sy < 0 || sx > view.width || sy > view.height) continue;
    inView.push({ id, d: (sx - cx) ** 2 + (sy - cy) ** 2 });
  }
  inView.sort((a, b) => a.d - b.d || (a.id < b.id ? -1 : a.id > b.id ? 1 : 0));
  return inView.slice(0, Math.max(0, n)).map((b) => b.id);
}
