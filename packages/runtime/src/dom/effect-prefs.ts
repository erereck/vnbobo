/**
 * Preferências do jogador que mudam as TRANSIÇÕES, o movimento do render e a VIBRAÇÃO (F8_DESENHO §5.4, FORMATO §7.5).
 * Dono: F8.07.
 *
 * - `transitionPrefs`: as opções de `browser.ts#runTransition` — "Reduzir flashes" (a transição `flash` vira esmaecer)
 *   e "Reduzir movimento" (Morph, empurrar, cobrir, puxar e zoom viram esmaecer).
 * - `renderMotion`: o `RenderContext.motion` pela preferência ("Reduzir movimento" = `reduced`: o Filtro do Slide fica
 *   com a granulação ESTÁTICA). O player também marca a raiz com `MOTION_ATTR` (`render/src/index.ts` lê) — o mesmo
 *   efeito sem precisar do contexto.
 * - `attachShakeVibration`: vibração curta do aparelho a cada efeito `shake` que RODA (decisão do filtro de efeitos —
 *   `core/effect-filter.ts#onEffectDecision`), só com `vibrate` ligada e "Reduzir tremores" desligada; sem
 *   `navigator.vibrate` (PC, iPhone) nada acontece.
 * O filtro dos EFEITOS da timeline e do slide resolvido mora em `core/effect-filter.ts`.
 */
import type { PlayerPrefs, Project } from '@vnbobo/format';
import { onEffectDecision } from '../core/effect-filter.ts';

/** Duração da vibração de um efeito `shake` (ms; curta — o tremor do palco já diz o resto). */
export const SHAKE_VIBRATION_MS = 60;

/** Atributo da raiz do player com "Reduzir movimento" (`data-nv-motion="reduced"` — o render obedece). */
export { MOTION_ATTR } from '@vnbobo/render';

/** "Reduzir flashes": a preferência do jogador, senão o padrão do projeto (`player.reduceFlashes`), senão desligado. */
export function reduceFlashes(prefs: Readonly<PlayerPrefs>, project: Pick<Project, 'player'>): boolean {
  return prefs.reduceFlashes ?? project.player.reduceFlashes ?? false;
}

/** As opções de transição que vêm das preferências (`runTransition`). */
export function transitionPrefs(
  prefs: Readonly<PlayerPrefs>,
  project: Pick<Project, 'player'>,
): { reduceFlashes: boolean; reduceMotion: boolean } {
  return { reduceFlashes: reduceFlashes(prefs, project), reduceMotion: prefs.reduceMotion === true };
}

/** `RenderContext.motion` pela preferência: `reduced` com "Reduzir movimento"; `undefined` = o padrão do render. */
export function renderMotion(prefs: Readonly<PlayerPrefs>): 'reduced' | undefined {
  return prefs.reduceMotion === true ? 'reduced' : undefined;
}

/** A vibração vale agora? (`vibrate` ligada e "Reduzir tremores" desligada.) */
export function vibrationOn(prefs: Readonly<PlayerPrefs>): boolean {
  return prefs.vibrate === true && prefs.reduceShake !== true;
}

/** O que a vibração usa do navegador (o `navigator`; os testes passam um espião). */
export interface VibrationTarget {
  vibrate?: (pattern: number | number[]) => boolean;
}

/**
 * Liga a vibração dos efeitos `shake`: 1 chamada a `navigator.vibrate` por efeito `shake` que roda, com as preferências
 * de AGORA (`prefs()`). Devolve o desligar (limpeza total).
 */
export function attachShakeVibration(prefs: () => Readonly<PlayerPrefs>, nav: VibrationTarget | undefined): () => void {
  if (!nav || typeof nav.vibrate !== 'function') return () => undefined;
  return onEffectDecision((d) => {
    if (d.mark !== 'shake' || !d.allowed || !vibrationOn(prefs())) return;
    try {
      nav.vibrate?.(SHAKE_VIBRATION_MS);
    } catch {
      // recusada pelo navegador (sem gesto ainda): segue sem vibrar
    }
  });
}
