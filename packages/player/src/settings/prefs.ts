/**
 * F8.07 — as preferências de LEITURA, INTENSIDADE e ACESSIBILIDADE fora da tela das Configurações (F8_DESENHO §5.4):
 * o aviso de mudança (`PREFS_EVENT`), o que vale na raiz do player ("Reduzir movimento" → `MOTION_ATTR`), a tela cheia
 * persistente (gravada em `prefs.fullscreen` e reaplicada no 1º gesto depois de abrir — o navegador exige gesto), o
 * "Alto contraste" das telas nativas pelo handle do tema (`bindHighContrast` — o app liga) e as opções PRÓPRIAS do jogo
 * (`player.options[]`, gravadas como flags de perfil — `gameOptionValue`/`seedGameOptions`).
 */
import type { JsonValue, PlayerPrefs, PlayerProfile, PlayerSettings, PlayerTheme } from '@vnbobo/format';
import { MOTION_ATTR } from '@vnbobo/render';

/** Evento (no `document`) de uma preferência que mudou nas Configurações; `detail` = `{ key }`. */
export const PREFS_EVENT = 'vnbobo:prefs';

/** As chaves que o aviso carrega (as preferências da F8.07 e as opções do jogo). */
export type PrefsKey =
  | 'boxOpacity'
  | 'highContrast'
  | 'fullscreen'
  | 'reduceMotion'
  | 'reduceShake'
  | 'vibrate'
  | 'textScale'
  | 'gameOption';

/** Avisa que `key` mudou (o app troca a paleta; a camada de VN reaplica o movimento). */
export function announcePrefs(doc: Document, key: PrefsKey): void {
  const Ev = doc.defaultView?.CustomEvent ?? globalThis.CustomEvent;
  if (typeof Ev !== 'function') return;
  doc.dispatchEvent(new Ev(PREFS_EVENT, { detail: { key } }));
}

/** Ouve os avisos de preferência. Devolve o desligar. */
export function onPrefsChange(doc: Document, fn: (key: PrefsKey) => void): () => void {
  const h = (e: Event): void => fn(((e as CustomEvent).detail as { key: PrefsKey } | null)?.key ?? 'gameOption');
  doc.addEventListener(PREFS_EVENT, h);
  return () => doc.removeEventListener(PREFS_EVENT, h);
}

/** Aplica na raiz do player o que vale para todo slide: "Reduzir movimento" (`data-nv-motion="reduced"`). */
export function applyRootPrefs(root: HTMLElement, prefs: Readonly<PlayerPrefs>): void {
  if (prefs.reduceMotion === true) root.setAttribute(MOTION_ATTR, 'reduced');
  else root.removeAttribute(MOTION_ATTR);
}

/** O que o "Alto contraste" usa do handle do tema (`player/src/theme` — `ThemeHandle.update`). */
export interface HighContrastTarget {
  update(theme: PlayerTheme | undefined, opts?: { highContrast?: boolean }): void;
}

/**
 * Liga o "Alto contraste" das telas nativas ao handle do tema que o app guarda (`PlayerApp.theme`): aplica a preferência
 * de agora e a de cada mudança (`PREFS_EVENT`). `theme()` = o tema em uso (troca com a versão nova publicada). Devolve o
 * desligar. PEDIDO ao plantão: o app chama isto depois de `applyPlayerTheme` (F8.07, `CONTRACT.md` do player).
 */
export function bindHighContrast(
  doc: Document,
  prefs: () => Readonly<PlayerPrefs>,
  handle: HighContrastTarget,
  theme: () => PlayerTheme | undefined,
): () => void {
  const apply = (): void => handle.update(theme(), { highContrast: prefs().highContrast === true });
  if (prefs().highContrast === true) apply();
  return onPrefsChange(doc, (key) => {
    if (key === 'highContrast') apply();
  });
}

// ---------------------------------------------------------------------------
// Tela cheia persistente
// ---------------------------------------------------------------------------

type FsElement = HTMLElement & { requestFullscreen?: (o?: object) => Promise<void> };

/** Quanto a saída da tela cheia espera antes de gravar a opção desligada (ms; fechar a aba no meio não conta). */
export const FULLSCREEN_OFF_GRACE_MS = 1000;

/** A Fullscreen API existe e está liberada (no iPhone não há). */
export function fullscreenSupported(doc: Document): boolean {
  const el = doc.documentElement as FsElement;
  return doc.fullscreenEnabled === true && typeof el.requestFullscreen === 'function';
}

/** Pede a tela cheia (dentro de um gesto); recusada = segue em janela. */
export async function requestFullscreen(doc: Document): Promise<boolean> {
  try {
    await (doc.documentElement as FsElement).requestFullscreen?.({ navigationUI: 'hide' });
    return true;
  } catch {
    return false;
  }
}

/**
 * Tela cheia PERSISTENTE: grava `prefs.fullscreen` a cada entrada/saída (botão ⛶, a opção das Configurações, Esc do
 * navegador) e, gravada ligada, reaplica no 1º gesto (clique/tecla) depois de abrir. Devolve o desligar.
 */
export function attachFullscreenPref(
  doc: Document,
  prefs: () => PlayerPrefs,
  persist: () => void,
): { restorePending(): boolean; dispose(): void } {
  const win = doc.defaultView;
  let pending = false;
  let offTimer: ReturnType<typeof setTimeout> | null = null;
  const cancelOff = (): void => {
    if (offTimer) clearTimeout(offTimer);
    offTimer = null;
  };
  const onChange = (): void => {
    const on = !!doc.fullscreenElement;
    cancelOff();
    const p = prefs();
    if ((p.fullscreen === true) === on) return;
    if (on) {
      p.fullscreen = true;
      persist();
      return;
    }
    // a SAÍDA só vale depois de um instante: fechar a aba/o navegador também tira a tela cheia (o evento chega antes
    // do `pagehide`) — e isso não é o jogador desligando a opção
    offTimer = setTimeout(() => {
      offTimer = null;
      if (doc.fullscreenElement || doc.visibilityState === 'hidden') return;
      delete prefs().fullscreen;
      persist();
    }, FULLSCREEN_OFF_GRACE_MS);
  };
  win?.addEventListener('pagehide', cancelOff);
  const onGesture = (): void => {
    stop();
    if (doc.fullscreenElement || prefs().fullscreen !== true) return;
    void requestFullscreen(doc);
  };
  const stop = (): void => {
    if (!pending) return;
    pending = false;
    win?.removeEventListener('click', onGesture, true);
    win?.removeEventListener('keydown', onGesture, true);
  };
  doc.addEventListener('fullscreenchange', onChange);
  if (win && prefs().fullscreen === true && !doc.fullscreenElement && fullscreenSupported(doc)) {
    pending = true;
    win.addEventListener('click', onGesture, true);
    win.addEventListener('keydown', onGesture, true);
  }
  return {
    restorePending: () => pending,
    dispose: () => {
      stop();
      cancelOff();
      win?.removeEventListener('pagehide', cancelOff);
      doc.removeEventListener('fullscreenchange', onChange);
    },
  };
}

// ---------------------------------------------------------------------------
// Opções do jogo (`player.options[]` → flags de perfil)
// ---------------------------------------------------------------------------

/** O valor de uma opção do jogo: a flag de perfil `id`, senão o `default` da opção. */
export function gameOptionValue(
  flags: Readonly<Record<string, JsonValue>>,
  opt: { id: string; default: boolean },
): boolean {
  const v = flags[opt.id];
  return v === undefined || v === null ? opt.default : v === true;
}

/**
 * Grava o `default` de cada opção do jogo que o jogador nunca mexeu (a flag ainda não existe no perfil): `flag(id)` nas
 * condições lê o valor certo desde o 1º slide. Devolve se mudou algo (o chamador grava o perfil).
 */
export function seedGameOptions(
  player: Pick<PlayerSettings, 'options'>,
  profile: Pick<PlayerProfile, 'flags'>,
): boolean {
  let changed = false;
  for (const o of player.options ?? []) {
    if (o.role === 'sensitive') continue; // a F8.15 decide a dela
    if (profile.flags[o.id] === undefined) {
      profile.flags[o.id] = o.default;
      changed = true;
    }
  }
  return changed;
}
