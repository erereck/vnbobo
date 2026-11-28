/**
 * PRÉVIA NO PALCO da aba Efeitos Artísticos (docs/EFEITOS_ARTISTICOS.md §3.2) — passar o mouse na galeria e o
 * Comparar com o Original. NADA no documento: nem Desfazer, nem "sujo", nem miniaturas dos slides. A camada do palco
 * (`stage-layer.tsx`, ligada em `canvas/layers/artistic.tsx`) registra aqui o `SlideView` montado; a prévia troca a
 * URL das imagens DENTRO do elemento do objeto (ou do fundo `.nv-bg`) — `<img src>`, `<image href>` (inclusive a do
 * `<pattern>` de um preenchimento de imagem, achado pelo `fill="url(#…)"`) e `background-image` — e guarda a de antes
 * para voltar. O palco remontado (comando, troca de slide) já desenha o documento: a prévia acaba sozinha.
 *
 * A imagem da prévia vem da FILA (`fx-queue.ts`: base reduzida ≤ 0,5 MP no Worker, cache por asset + efeitos), com
 * ATRASO de 120 ms (passar o mouse rápido pela galeria não enfileira 64 assaduras).
 */
import type { AssetId, ColorOp, ImageRef, ObjectId, SlideId } from '@vnbobo/format';
import type { SlideView } from '@vnbobo/render';
import type { EditorEnv } from '../app/env.tsx';
import { loadImageBlob } from '../image-tools/client.ts';
import { FX_QUEUE, fxQueue, type FxSource } from './fx-queue.ts';
import { artisticOf, withoutArtistic, type ArtTarget, type ArtisticOp } from './model.ts';

export const STAGE_PREVIEW = Object.freeze({
  /** Atraso antes de pedir a prévia (ms). */
  delayMs: 120,
});

// ---------------------------------------------------------------------------
// O palco montado
// ---------------------------------------------------------------------------

interface StageRef {
  slide: SlideId;
  view: () => SlideView | null;
}

let stage: StageRef | null = null;
const stageListeners = new Set<() => void>();

/** A camada do palco registra (e solta) o `SlideView` montado. */
export function registerStage(ref: StageRef | null): void {
  restoreStage();
  stage = ref;
  for (const f of stageListeners) f();
}

export const stageRegistered = (): boolean => stage !== null;

// ---------------------------------------------------------------------------
// Trocar e voltar URLs
// ---------------------------------------------------------------------------

interface Swap {
  el: Element;
  attr: 'src' | 'href' | 'style';
  old: string;
}

let swaps: Swap[] = [];

/** Elementos com URL de imagem dentro de `scope` (e os `<pattern>` que ele usa, procurados em `root`). */
export function imageElements(scope: Element, root: ParentNode): Element[] {
  const out = new Set<Element>();
  const visit = (el: Element): void => {
    const tag = el.tagName.toLowerCase();
    if (tag === 'img' || tag === 'image') out.add(el);
    const style = el.getAttribute('style') ?? '';
    if (/background-image\s*:\s*url\(/i.test(style)) out.add(el);
    const fill = el.getAttribute('fill') ?? '';
    const m = /^url\(\s*["']?#([^"')]+)["']?\s*\)$/.exec(fill);
    if (m) {
      const id = m[1] as string;
      const pat = Array.from(root.querySelectorAll('pattern')).find((p) => p.getAttribute('id') === id);
      if (pat) for (const img of Array.from(pat.querySelectorAll('image'))) out.add(img);
    }
  };
  visit(scope);
  for (const el of Array.from(scope.querySelectorAll('*'))) visit(el);
  return [...out];
}

function swapUrl(el: Element, url: string): void {
  const tag = el.tagName.toLowerCase();
  if (tag === 'img') {
    swaps.push({ el, attr: 'src', old: el.getAttribute('src') ?? '' });
    el.setAttribute('src', url);
  } else if (tag === 'image') {
    swaps.push({ el, attr: 'href', old: el.getAttribute('href') ?? '' });
    el.setAttribute('href', url);
  } else {
    const h = el as HTMLElement;
    swaps.push({ el, attr: 'style', old: h.style.backgroundImage });
    h.style.backgroundImage = `url("${url}")`;
  }
}

/** Volta as URLs trocadas (o palco mostra o documento de novo). */
export function restoreStage(): void {
  for (const s of swaps.reverse()) {
    if (!s.el.isConnected) continue;
    if (s.attr === 'style') (s.el as HTMLElement).style.backgroundImage = s.old;
    else s.el.setAttribute(s.attr, s.old);
  }
  swaps = [];
}

/** O elemento do alvo no palco montado (`null` = outro slide ou não montado). */
function scopeOf(view: SlideView, t: ArtTarget): Element | null {
  if (t.kind === 'background') return view.root.querySelector('.nv-bg');
  return view.get(t.id as ObjectId)?.el ?? null;
}

/** Troca a imagem dos alvos no palco por `urls` (mesma ordem). Devolve quantos elementos trocou. */
export function showOnStage(targets: readonly ArtTarget[], urls: readonly (string | null)[]): number {
  restoreStage();
  const view = stage?.view();
  if (!view || !stage) return 0;
  let n = 0;
  targets.forEach((t, i) => {
    const url = urls[i];
    if (!url || t.slide !== stage?.slide) return;
    const scope = scopeOf(view, t);
    if (!scope) return;
    for (const el of imageElements(scope, view.root)) {
      swapUrl(el, url);
      n++;
    }
  });
  return n;
}

// ---------------------------------------------------------------------------
// Prévia (passar o mouse) e Comparar
// ---------------------------------------------------------------------------

/** A base reduzida de um alvo na fila (asset + cores não artísticas + tamanho). */
export function sourceFor(env: EditorEnv, ref: ImageRef, maxPixels: number): FxSource {
  const baseOps = withoutArtistic(ref.colorOps);
  const asset = ref.asset as AssetId;
  const mime = env.store.getState().doc?.project.assets[asset]?.mime;
  const assets = env.assets;
  return {
    token: `${asset}|${JSON.stringify(baseOps)}|${maxPixels}`,
    asset,
    baseOps,
    ...(mime ? { mime } : {}),
    maxPixels,
    load: () => {
      if (!assets) return Promise.reject(new Error('sem projeto'));
      return loadImageBlob(assets.mediaUrl(asset));
    },
  };
}

let timer: ReturnType<typeof setTimeout> | null = null;
let token = 0;
let cancels: (() => void)[] = [];
/** A promessa da prévia que ainda espera (cancelar = `false`). */
let settle: ((shown: boolean) => void) | null = null;
let mode: 'none' | 'preview' | 'compare' = 'none';
const modeListeners = new Set<() => void>();

const setMode = (m: typeof mode): void => {
  if (mode === m) return;
  mode = m;
  for (const f of modeListeners) f();
};

export const stageMode = (): typeof mode => mode;

/** Avisa quando a prévia/Comparar liga ou desliga (o botão Comparar mostra o estado). */
export function onStageMode(fn: () => void): () => void {
  modeListeners.add(fn);
  return () => modeListeners.delete(fn);
}

function cancelPending(): void {
  if (timer) clearTimeout(timer);
  timer = null;
  for (const c of cancels.splice(0)) c();
  token++;
  const s = settle;
  settle = null;
  s?.(false);
}

/**
 * PRÉVIA ao passar o mouse: depois de `STAGE_PREVIEW.delayMs`, cada alvo mostra `list(alvo)` (os efeitos que ficariam)
 * na assadura reduzida. Devolve a promessa de quando a prévia apareceu (testes; `false` = trocada/cancelada).
 */
export function hoverPreview(
  env: EditorEnv,
  targets: readonly ArtTarget[],
  list: (t: ArtTarget) => ArtisticOp[],
  delayMs: number = STAGE_PREVIEW.delayMs,
): Promise<boolean> {
  cancelPending();
  const mine = token;
  return new Promise<boolean>((done) => {
    const resolve = (v: boolean): void => {
      if (settle === resolve) settle = null;
      done(v);
    };
    settle = resolve;
    timer = setTimeout(() => {
      timer = null;
      if (mine !== token) return resolve(false);
      const jobs = targets.map((t) => {
        const ops: ColorOp[] = list(t);
        const r = fxQueue().render(sourceFor(env, t.ref, FX_QUEUE.previewPixels), ops, 0);
        cancels.push(r.cancel);
        return r.promise;
      });
      void Promise.all(jobs).then((rs) => {
        if (mine !== token) return resolve(false);
        cancels = [];
        const n = showOnStage(
          targets,
          rs.map((r) => r?.url ?? null),
        );
        setMode('preview');
        resolve(n > 0);
      });
    }, delayMs);
  });
}

/** Tira a prévia (mouse saiu da galeria, galeria fechou). */
export function endPreview(): void {
  cancelPending();
  if (mode === 'preview') {
    restoreStage();
    setMode('none');
  }
}

/**
 * COMPARAR COM O ORIGINAL: o palco mostra cada alvo SEM os efeitos artísticos (as cores e correções ficam) — a URL
 * do resolvedor do editor (que assa as cores, se houver). Não muda o documento.
 */
export function startCompare(env: EditorEnv, targets: readonly ArtTarget[]): number {
  cancelPending();
  const assets = env.assets;
  if (!assets) return 0;
  const urls = targets.map((t) => {
    if (!artisticOf(t.ref.colorOps).length) return null;
    const ops = withoutArtistic(t.ref.colorOps);
    const ref: ImageRef = { ...t.ref };
    if (ops.length) ref.colorOps = ops;
    else delete ref.colorOps;
    return assets.imageUrl(ref);
  });
  const n = showOnStage(targets, urls);
  setMode(n > 0 ? 'compare' : 'none');
  return n;
}

export function endCompare(): void {
  if (mode !== 'compare') return;
  restoreStage();
  setMode('none');
}

/** Solta tudo (troca de projeto, testes). */
export function resetStagePreview(): void {
  cancelPending();
  restoreStage();
  setMode('none');
}
