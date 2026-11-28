/**
 * Utilitários INTERNOS de quadro (não saem no barril): `requestAnimationFrame` com queda para
 * `setTimeout` (happy-dom, aba em segundo plano), relógio monotônico e interpolação simples.
 * Dono: T10.
 */
import { RUNTIME_CONFIG } from '../core/config.ts';

export type FrameHandle = { cancel(): void };

/** Relógio monotônico em ms. */
export function nowMs(): number {
  return typeof performance !== 'undefined' && typeof performance.now === 'function' ? performance.now() : Date.now();
}

/** Próximo quadro (rAF quando existir; senão `setTimeout` de um quadro de 60 Hz). */
export function nextFrame(win: (Window & typeof globalThis) | null | undefined, fn: (t: number) => void): FrameHandle {
  const w = win ?? (typeof window !== 'undefined' ? window : undefined);
  if (w && typeof w.requestAnimationFrame === 'function') {
    const id = w.requestAnimationFrame((t) => fn(t));
    return { cancel: () => w.cancelAnimationFrame(id) };
  }
  const id = setTimeout(() => fn(nowMs()), RUNTIME_CONFIG.fixedStepMs);
  return { cancel: () => clearTimeout(id) };
}

/**
 * Interpola `p` de 0 a 1 em `ms` (um passo por quadro); `signal` abortado completa na hora
 * (`step(1)`). Resolve quando termina. `ms <= 0` → `step(1)` imediato.
 */
export function tween(
  win: (Window & typeof globalThis) | null | undefined,
  ms: number,
  step: (p: number) => void,
  signal?: AbortSignal,
): Promise<void> {
  if (ms <= 0 || signal?.aborted) {
    step(1);
    return Promise.resolve();
  }
  return new Promise((resolve) => {
    const start = nowMs();
    let handle: FrameHandle | null = null;
    let done = false;
    const finish = (): void => {
      if (done) return;
      done = true;
      handle?.cancel();
      signal?.removeEventListener('abort', finish);
      step(1);
      resolve();
    };
    signal?.addEventListener('abort', finish, { once: true });
    const tick = (): void => {
      if (done) return;
      const p = Math.min(1, (nowMs() - start) / ms);
      if (p >= 1) {
        finish();
        return;
      }
      step(p);
      handle = nextFrame(win, tick);
    };
    step(0);
    handle = nextFrame(win, tick);
  });
}

/** Curva suave (ease-in-out) para transições. */
export function easeInOut(p: number): number {
  return p < 0.5 ? 2 * p * p : 1 - Math.pow(-2 * p + 2, 2) / 2;
}
