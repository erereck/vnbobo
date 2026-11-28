/**
 * O que o formato instalado JÁ tem da F8 (F8_DESENHO §1). O gerador confere na hora, pelo próprio validador do
 * formato: com o campo, emite; sem ele, "ainda sem efeito" (ROTEIRO.md §4.1). Assim, quando o S0 marco 1 sai, o
 * gerador passa a emitir sem mudar de código. Puro. Dono: F8.03a.
 */
import { ENGINE_ACCEPT, GAME_FUNCTIONS, validateProject, validateSlide, type Issue } from '@vnbobo/format';

export interface FormatFeatures {
  readonly autoStop: boolean;
  readonly autoHoldMs: boolean;
  readonly portrait: boolean;
  readonly intensity: boolean;
  readonly sectionScope: boolean;
  readonly lockedTitle: boolean;
  /** PE22: `Chapter.contentWarning` (F8.15). */
  readonly contentWarning: boolean;
  readonly options: boolean;
  readonly replay: boolean;
  /** Valores novos de `MenuAction.menu` aceitos (`backlog`, `quit`). */
  readonly menus: ReadonlySet<string>;
  /** Funções do jogo conhecidas (`GAME_FUNCTIONS`). */
  readonly functions: ReadonlySet<string>;
}

const BASE_SLIDE = {
  id: 'p.s1',
  hidden: false,
  background: { type: 'none' },
  objects: [],
  advance: { onClick: false },
};

/** O campo foi aceito sem "campo desconhecido"? */
function accepted(result: { ok: boolean; warnings: readonly Issue[] }, key: string): boolean {
  return result.ok && !result.warnings.some((w) => w.path.endsWith(`.${key}`));
}

// Cada chamada ao validador cabe numa linha, com `ENGINE_ACCEPT` como 2º argumento EXATO: a varredura do
// fechamento da F6 (format/test/f6-close.test.ts) lê o TEXTO do argumento — uma vírgula final o reprova.
function slideAccepts(extra: Record<string, unknown>, key: string): boolean {
  return accepted(validateSlide({ ...BASE_SLIDE, ...extra }, ENGINE_ACCEPT), key);
}

function slideOk(extra: Record<string, unknown>): boolean {
  return validateSlide({ ...BASE_SLIDE, ...extra }, ENGINE_ACCEPT).ok;
}

function baseProject(patch: (p: Record<string, unknown>) => void): Record<string, unknown> {
  const p: Record<string, unknown> = {
    format: 'novelo/1',
    id: 'p',
    title: 'p',
    stage: { w: 960, h: 540 },
    start: 'p.s1',
    chapters: [
      {
        id: 'p',
        title: 'p',
        start: 'p.s1',
        sections: [{ id: 's', title: 's', file: 'chapters/p/s.json', slides: ['p.s1'] }],
      },
    ],
    variables: [],
    tables: [],
    tracks: [],
    characters: [],
    fonts: { substitutions: {} },
    player: {
      kiosk: true,
      dialogueTapAdvance: true,
      typewriterSpeed: 1,
      pauseEverywhere: true,
      saveSlots: 3,
      autosave: true,
      orientation: 'landscape',
      minTouchPx: 44,
      reduceFlashes: false,
      storyMode: false,
    },
    assets: {},
  };
  patch(p);
  return p;
}

let cached: FormatFeatures | undefined;

/** Confere (uma vez por processo) os campos da F8 no formato instalado. */
export function probeFormatFeatures(): FormatFeatures {
  if (cached) return cached;
  const menus = new Set<string>();
  for (const menu of ['backlog', 'quit']) if (slideOk({ onEnter: [{ do: 'menu', menu }] })) menus.add(menu);
  const effect = {
    target: { object: 'p.s1/1' },
    class: 'emph',
    start: 'with',
    delay: 0,
    behaviors: [{ type: 'set', attr: 'style.visibility', to: 'visible', delay: 0, dur: 1 }],
  };
  const sectionScoped = baseProject((p) => {
    p['variables'] = [{ name: 'v', type: 'number', initial: 0, scope: 'section', chapter: 'p', section: 's' }];
  });
  const withLockedTitle = baseProject((p) => {
    (p['chapters'] as Record<string, unknown>[])[0]!['lockedTitle'] = 'x';
  });
  const withWarning = baseProject((p) => {
    (p['chapters'] as Record<string, unknown>[])[0]!['contentWarning'] = 'x';
  });
  const withOptions = baseProject((p) => {
    (p['player'] as Record<string, unknown>)['options'] = [];
  });
  cached = {
    autoStop: slideAccepts({ autoStop: true }, 'autoStop'),
    autoHoldMs: slideAccepts({ autoHoldMs: 1000 }, 'autoHoldMs'),
    portrait: slideAccepts({ line: { runs: [{ text: 'x' }], portrait: null }, layout: null }, 'portrait'),
    intensity: slideAccepts(
      { timeline: { main: [{ trigger: 'auto', effects: [{ ...effect, intensity: 'shake' }] }] } },
      'intensity',
    ),
    replay: slideOk({ onEnter: [{ do: 'startChapter', chapter: 'p', mode: 'replay' }] }),
    sectionScope: validateProject(sectionScoped, ENGINE_ACCEPT).ok,
    lockedTitle: accepted(validateProject(withLockedTitle, ENGINE_ACCEPT), 'lockedTitle'),
    contentWarning: accepted(validateProject(withWarning, ENGINE_ACCEPT), 'contentWarning'),
    options: accepted(validateProject(withOptions, ENGINE_ACCEPT), 'options'),
    menus,
    functions: new Set(GAME_FUNCTIONS.map((f) => f.name)),
  };
  return cached;
}

/** Nenhum campo da F8 (o formato de antes do S0 marco 1) — para os testes. */
export const NO_F8_FEATURES: FormatFeatures = Object.freeze({
  autoStop: false,
  autoHoldMs: false,
  portrait: false,
  intensity: false,
  sectionScope: false,
  lockedTitle: false,
  contentWarning: false,
  options: false,
  replay: false,
  menus: new Set<string>(),
  functions: new Set(
    GAME_FUNCTIONS.map((f) => f.name).filter((n) => !['here', 'times', 'chosen', 'hasSave'].includes(n)),
  ),
});
