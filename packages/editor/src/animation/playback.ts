/**
 * REPRODUZIR as animações NO PALCO (docs/EDITOR.md §10; dono: E10): a mesma semântica do jogo — o
 * amostrador do runtime (`compileTimeline` + `sampleTimeline`) aplicado nos handles do `SlideView` do
 * palco (`useCanvas().api.view()`), com o re-render suspenso pelo chamador. Os grupos da sequência
 * principal tocam um atrás do outro (os "Ao Clicar" também — é a prévia, como o "Visualizar" do
 * PowerPoint); "Reproduzir a partir de" começa num grupo (os anteriores ficam no estado final).
 * Sequências interativas e comandos de mídia não tocam na prévia.
 */
import type { ObjectId, Rect, Slide } from '@vnbobo/format';
import type { SlideView } from '@vnbobo/render';
import { compileTimeline, sampleTimeline, type TargetKey } from '@vnbobo/runtime/core';

export interface PlaybackOptions {
  /** Grupo da sequência principal de onde começa (padrão 0). */
  fromGroup?: number;
  /** Repetição infinita: toca no máximo isto (ms) depois do fim natural. */
  infiniteMs?: number;
  /** Relógio (testes). */
  now?: () => number;
  /** Quadro (testes: síncrono). */
  frame?: (cb: () => void) => number;
  cancelFrame?: (id: number) => void;
  /** Cada amostra aplicada (ms desde o início). */
  onFrame?: (t: number) => void;
  /** Terminou (sozinho ou por `stop`). */
  onEnd?: () => void;
}

export interface Playback {
  /** Duração total da prévia (ms). */
  readonly total: number;
  stop(): void;
  /** Os objetos que a prévia mexeu (para devolver ao estado do palco). */
  readonly touched: ReadonlySet<ObjectId>;
}

interface PartRef {
  handle: NonNullable<ReturnType<SlideView['get']>>;
  part?: HTMLElement;
}

/** Toca a timeline do slide no `view` montado. */
export function playTimeline(
  view: SlideView,
  slide: Slide,
  stage: { w: number; h: number },
  opts: PlaybackOptions = {},
): Playback {
  const tl = compileTimeline(slide, () => null);
  const from = Math.max(0, Math.min(opts.fromGroup ?? 0, Math.max(0, tl.main.length - 1)));
  const started = new Map<string, number>();
  let t = 0;
  for (let i = from; i < tl.main.length; i++) {
    started.set(`main:${i}`, t);
    t += tl.main[i]?.end ?? 0;
  }
  // os grupos antes de `from` já terminaram (estado final)
  let back = 0;
  for (let i = from - 1; i >= 0; i--) {
    back -= (tl.main[i]?.end ?? 0) + 1;
    started.set(`main:${i}`, back);
  }
  const total = t;
  const limit = tl.hasInfinite ? total + (opts.infiniteMs ?? 6000) : total;
  const triggers = { started };
  const parts = new Map<TargetKey, PartRef | null>();
  const geom = new Map<TargetKey, Rect>();
  const touched = new Set<ObjectId>();

  const partOf = (key: TargetKey): PartRef | null => {
    if (parts.has(key)) return parts.get(key) ?? null;
    const hash = key.lastIndexOf('#');
    const handle = view.get(hash >= 0 ? key.slice(0, hash) : key);
    let ref: PartRef | null = null;
    if (handle) {
      if (hash < 0) ref = { handle };
      else {
        const suffix = key.slice(hash + 1);
        const tp = handle.textParts();
        let part: HTMLElement | null | undefined;
        if (suffix === 'bg') part = tp?.background ?? null;
        else {
          const i = Number(suffix.slice(1));
          part = (suffix[0] === 'p' ? tp?.paragraphs : suffix[0] === 'w' ? tp?.words : tp?.letters)?.[i];
        }
        ref = part ? { handle, part } : suffix === 'bg' ? { handle } : null;
      }
    }
    parts.set(key, ref);
    return ref;
  };
  const geometry = (key: TargetKey): Rect => {
    let r = geom.get(key);
    if (r) return r;
    const ref = partOf(key);
    r = !ref ? { x: 0, y: 0, w: 1, h: 1 } : ref.part ? ref.handle.partBounds(ref.part) : ref.handle.baseBounds();
    geom.set(key, r);
    return r;
  };
  const hidden = (id: ObjectId): boolean => view.get(id)?.object.hidden === true;

  const now = opts.now ?? (() => performance.now());
  const frame = opts.frame ?? ((cb: () => void) => requestAnimationFrame(cb));
  const cancel = opts.cancelFrame ?? ((id: number) => cancelAnimationFrame(id));
  const t0 = now();
  let raf = 0;
  let stopped = false;
  const applied = new Map<TargetKey, string>();

  const apply = (at: number): void => {
    const sample = sampleTimeline(tl, at, triggers, geometry, stage, undefined, { hiddenObjects: hidden });
    for (const [key, v] of sample.visuals) {
      const sig = `${v.tx},${v.ty},${v.sx},${v.sy},${v.rot},${v.opacity},${v.visible},${v.clip}`;
      if (applied.get(key) === sig) continue;
      applied.set(key, sig);
      const ref = partOf(key);
      if (!ref) continue;
      touched.add(ref.handle.id);
      ref.handle.setVisual(v, ref.part);
    }
    opts.onFrame?.(at);
  };

  const finish = (): void => {
    if (stopped) return;
    stopped = true;
    cancel(raf);
    opts.onEnd?.();
  };

  const tick = (): void => {
    if (stopped) return;
    const at = now() - t0;
    apply(Math.min(at, limit));
    if (at >= limit) finish();
    else raf = frame(tick);
  };
  apply(0);
  if (tl.targets.length === 0 || limit <= 0) {
    // nada a tocar (ou tudo instantâneo): o estado final e pronto
    apply(limit);
    queueMicrotask(finish);
  } else raf = frame(tick);

  return { total, stop: finish, touched };
}
