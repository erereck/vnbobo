/**
 * AQUECIMENTO da gravação: depois de cada edição, em fatias ociosas (`requestIdleCallback`, ≤ 8 ms
 * cada), os bytes dos slides das seções SUJAS entram no cache de `serialize.ts` — o 1º Ctrl+B de uma
 * seção grande (4,4 MB no ep3 do SUB) não paga a serialização inteira (~45–60 ms medidos no Edge),
 * só a do slide editado mais a cópia. Só a sessão que grava aquece; nada muda no documento.
 */
import { browserIdleScheduler, type IdleDeadlineLike, type IdleScheduler } from '../doc/refs.ts';
import { changedSince, sectionFileOf } from '../doc/model.ts';
import type { Slide } from '@vnbobo/format';
import type { EditorStore } from '../doc/store.ts';
import { warmSlideBytes } from './serialize.ts';
import type { ProjectSession } from './session.ts';

/** Teto de uma fatia ociosa (ms). */
const SLICE_MS = 8;

export interface SaveWarmer {
  /** Slides aquecidos até agora (testes/medida). */
  warmed(): number;
  stop(): void;
}

/** Liga o aquecimento para a sessão (padrão: o agendador ocioso do navegador; fora dele, nada). */
export function startSaveWarmer(
  session: ProjectSession,
  store: EditorStore,
  schedule: IdleScheduler | null = browserIdleScheduler(),
): SaveWarmer {
  let warmed = 0;
  let queue: Slide[] = [];
  let stale = true;
  let cancel: (() => void) | null = null;
  let stopped = false;

  /** As seções sujas do documento atual → os slides delas ainda fora do cache (feito na fatia). */
  const refill = (): void => {
    stale = false;
    queue = [];
    const { doc, savedDoc } = store.getState();
    if (!doc || !savedDoc || session.readOnly) return;
    for (const key of changedSince(savedDoc, doc).sections) {
      const [chapter, section] = key.split('/') as [string, string];
      const file = sectionFileOf(doc, chapter, section);
      if (file) queue.push(...file.slides);
    }
  };

  const run = (deadline: IdleDeadlineLike): void => {
    cancel = null;
    if (stopped) return;
    const t0 = performance.now();
    if (stale) refill();
    while (queue.length) {
      if (warmSlideBytes(queue.pop() as Slide)) warmed++;
      if (performance.now() - t0 >= SLICE_MS || deadline.timeRemaining() <= 1) break;
    }
    if (queue.length || stale) cancel = schedule?.(run) ?? null;
  };

  const unsubscribe = schedule
    ? store.subscribe((s, prev) => {
        if (stopped || (s.doc === prev.doc && s.savedDoc === prev.savedDoc)) return;
        stale = true;
        cancel ??= schedule(run);
      })
    : () => undefined;

  const api: SaveWarmer = {
    warmed: () => warmed,
    stop() {
      stopped = true;
      unsubscribe();
      cancel?.();
      cancel = null;
    },
  };
  session.cleanups.push(() => api.stop());
  return api;
}
