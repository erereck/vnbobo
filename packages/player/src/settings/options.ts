/**
 * As OPÇÕES de jogo das Configurações: "Pular minigames (modo história)", "Reduzir flashes" e as opções dos módulos de
 * minigame (`projectModules` → `ModuleOption`). Extraído na F8 (S1, extração mecânica — nada mudou) de `screens.ts`
 * (`PlayerScreens.settings`, os dois interruptores) e de `app.ts` (`moduleOptionToggles`). Dono depois do S1: F8.07
 * (onda 2b: as opções do jogo `player.options[]`, "Reduzir movimento"/"Reduzir tremores", vibração).
 */
import type { JsonValue, PlayerPrefs, Project } from '@vnbobo/format';
import { projectModules, type ModuleInclude } from '@vnbobo/modules';
import type { ScreensHost, ToggleFn } from '../screens.ts';
import { h } from '../ui.ts';
import { announcePrefs, gameOptionValue } from './prefs.ts';

/** "Pular minigames (modo história)": a preferência do jogador, senão o padrão do projeto. */
export function storyModeToggle(host: ScreensHost, toggle: ToggleFn): HTMLElement {
  const prefs = host.prefs();
  const project = host.project;
  return toggle(
    'Pular minigames (modo história)',
    () => prefs.storyMode ?? project.player.storyMode,
    (v) => (prefs.storyMode = v),
    'story-mode',
  );
}

/** "Reduzir flashes": a preferência do jogador, senão o padrão do projeto (o runtime troca a transição `flash`). */
export function reduceFlashesToggle(host: ScreensHost, toggle: ToggleFn): HTMLElement {
  const prefs = host.prefs();
  const project = host.project;
  return toggle(
    'Reduzir flashes',
    () => prefs.reduceFlashes ?? project.player.reduceFlashes,
    (v) => (prefs.reduceFlashes = v),
    'reduce-flashes',
  );
}

/**
 * Opções dos módulos declarados E registrados (`projectModules` → `ModuleOption`, F2b): um
 * interruptor por opção, gravando `prefs.modules[<id do projeto>][key]` (ligado = o valor `on`;
 * desligado = chave ausente). O módulo lê no próximo começo (`ctx.config`). Módulo que não roda
 * (cartão do modo história) não mostra opção nenhuma. `include` = o critério de registro do app (só `?dev=1` abre os
 * em teste).
 */
export function moduleOptionToggles(
  doc: Document,
  project: Project,
  prefs: PlayerPrefs,
  include: ModuleInclude | undefined,
  toggle: (label: string, get: () => boolean, set: (v: boolean) => void, id: string) => HTMLElement,
): HTMLElement[] {
  const out: HTMLElement[] = [];
  for (const m of projectModules(project, include ?? 'ready')) {
    if (!m.registered) continue;
    for (const opt of m.options) {
      if (opt.kind !== 'toggle') continue;
      const el = toggle(
        opt.label,
        () => JSON.stringify(prefs.modules?.[m.id]?.[opt.key]) === JSON.stringify(opt.on),
        (v) => {
          const all = (prefs.modules ??= {});
          const mine = { ...(all[m.id] ?? {}) };
          if (v) mine[opt.key] = opt.on;
          else delete mine[opt.key];
          if (Object.keys(mine).length) all[m.id] = mine;
          else delete all[m.id];
          if (!Object.keys(all).length) delete prefs.modules;
        },
        `module-${m.id}-${opt.key}`,
      );
      if (opt.help) el.title = opt.help;
      out.push(el);
      if (opt.help) out.push(h(doc, 'p', { class: 'nvp-small nvp-help', text: opt.help }));
    }
  }
  return out;
}

// ---------------------------------------------------------------------------
// F8.07 — intensidade e opções próprias do jogo
// ---------------------------------------------------------------------------

/** Um interruptor de preferência booleana do jogador (ausente = desligada) que avisa a mudança (`PREFS_EVENT`). */
function prefToggle(
  host: ScreensHost,
  toggle: ToggleFn,
  label: string,
  key: 'highContrast' | 'reduceMotion' | 'reduceShake' | 'vibrate',
  id: string,
): HTMLElement {
  const prefs = host.prefs();
  return toggle(
    label,
    () => prefs[key] === true,
    (v) => {
      if (v) prefs[key] = true;
      else delete prefs[key];
      announcePrefs(host.doc, key);
    },
    id,
  );
}

/** A vibração faz sentido aqui? (`navigator.vibrate` e um aparelho de toque — "nada no PC".) */
export function vibrationAvailable(doc: Document): boolean {
  const win = doc.defaultView;
  const nav = win?.navigator as (Navigator & { vibrate?: unknown }) | undefined;
  return typeof nav?.vibrate === 'function' && win?.matchMedia?.('(pointer: coarse)').matches === true;
}

/**
 * "Alto contraste", "Reduzir movimento", "Reduzir tremores" e, num aparelho de toque com vibração, "Vibração nos
 * tremores" (o runtime nunca vibra com "Reduzir tremores" ligada — `vibrationOn`).
 */
export function intensityToggles(host: ScreensHost, toggle: ToggleFn): HTMLElement[] {
  const out = [
    prefToggle(host, toggle, 'Alto contraste', 'highContrast', 'high-contrast'),
    prefToggle(host, toggle, 'Reduzir movimento', 'reduceMotion', 'reduce-motion'),
    prefToggle(host, toggle, 'Reduzir tremores', 'reduceShake', 'reduce-shake'),
  ];
  if (vibrationAvailable(host.doc)) out.push(prefToggle(host, toggle, 'Vibração nos tremores', 'vibrate', 'vibrate'));
  return out;
}

/**
 * As opções PRÓPRIAS do jogo (`player.options[]`), por grupo (`group`; ausente = "Opções do jogo"): um interruptor por
 * opção, gravando a FLAG DE PERFIL `id` (`flag("<id>")` nas condições — vale no próximo slide). `flags` = as flags do
 * perfil vivo (`PlayerProfile.flags`). Sem opções, nada.
 */
export function gameOptionToggles(
  doc: Document,
  project: Pick<Project, 'player'>,
  flags: Record<string, JsonValue>,
  toggle: ToggleFn,
): HTMLElement[] {
  const options = project.player.options ?? [];
  if (!options.length) return [];
  const groups = new Map<string, HTMLElement[]>();
  for (const opt of options) {
    const g = opt.group ?? 'Opções do jogo';
    const el = toggle(
      opt.label,
      () => gameOptionValue(flags, opt),
      (v) => {
        flags[opt.id] = v;
        announcePrefs(doc, 'gameOption');
      },
      `option-${opt.id}`,
    );
    const list = groups.get(g) ?? [];
    list.push(el);
    groups.set(g, list);
  }
  const out: HTMLElement[] = [];
  for (const [g, els] of groups) out.push(h(doc, 'h3', { class: 'nvp-settings-group', text: g }), ...els);
  return out;
}
