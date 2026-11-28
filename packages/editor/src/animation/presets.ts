/**
 * BIBLIOTECA DE ANIMAÇÕES do editor (docs/EDITOR.md §10; dono: E10) — PURO (sem DOM).
 *
 * O runtime não conhece presets: ele toca as 7 primitivas que o PowerPoint grava (FORMATO §7). Para
 * o editor, um preset é um MODELO que gera os comportamentos EXATAMENTE como o PowerPoint grava
 * (`build`) e que sabe ler de volta os parâmetros de um efeito (`read`: duração, direção, graus,
 * caminho). Um efeito "é" do preset quando `build(read(efeito))` reproduz os comportamentos dele
 * byte a byte (`matchPreset`); o que não reproduz aparece como **Personalizada** — só tempo e ordem
 * editáveis, nada se perde.
 *
 * Os 14 presets que cobrem 97,5 % dos 4.218 efeitos dos 3 jogos importados (contados em
 * `local/projects` em 15/10/2026; o censo da análise dizia 97,6 % de 4.215):
 *
 * | # | Preset (classe:id) | efeitos | acum. |
 * |---|---|---|---|
 * | 1 | entr:23 Zoom (por letra = o typewriter do SUB) | 1.290 | 30,6 % |
 * | 2 | entr:10 Esmaecer | 1.039 | 55,2 % |
 * | 3 | entr:55 Expandir (por letra = o typewriter do Salve) | 711 | 72,1 % |
 * | 4 | entr:2 Voar para Dentro | 655 | 87,6 % |
 * | 5 | exit:2 Voar para Fora | 96 | 89,9 % |
 * | 6 | exit:10 Esmaecer | 47 | 91,0 % |
 * | 7 | emph:8 Girar | 43 | 92,0 % |
 * | 8 | exit:50 Comprimir | 41 | 93,0 % |
 * | 9 | entr:49 Girador | 35 | 93,8 % |
 * | 10 | exit:49 Girador | 34 | 94,6 % |
 * | 11 | emph:32 Gangorra | 34 | 95,4 % |
 * | 12 | entr:22 Revelar | 32 | 96,2 % |
 * | 13 | media:1 Reproduzir | 30 | 96,9 % |
 * | 14 | path:0 Trajetória Personalizada | 27 | 97,5 % |
 *
 * Mais os básicos que um jogo NOVO precisa: Aparecer/Desaparecer (entr/exit 1), Pausar (media 2, o
 * "Ao Ser Clicado" do áudio — E08) e as Linhas (trajetórias 42/35/63/64; todas as trajetórias têm o
 * mesmo modelo — só o caminho muda); e os 5 seguintes da contagem (Ascender, Descer, Comprimir de
 * entrada, Contrair, Subir e Sumir: +39 efeitos). Reconhecidos nos 3 jogos: 4.196 de 4.218 (99,5 %;
 * `test/anim-presets.test.ts`); o resto (22: Esticar, Pulsar, Saltar, Giro Esmaecido, Cunha) fica Personalizada.
 *
 * Parâmetros de nível de EFEITO (Iniciar, Atraso, Repetir, Ida e volta, Suavizar início/fim, Animar
 * texto por letra/palavra) não fazem parte do preset: o Painel de Animação edita à parte, e trocar
 * de preset os mantém.
 */
import type { Behavior, Effect, EffectClass, Iterate, Ms } from '@vnbobo/format';

/** Parâmetros que um preset lê de um efeito e usa para gerar os comportamentos. */
export interface PresetParams {
  /** Duração (ms) — o "Duração" do Painel de Animação. */
  readonly dur: Ms;
  /** Subtipo (direção) do PowerPoint. */
  readonly subtype?: number;
  /** Graus (Girar). */
  readonly amount?: number;
  /** Caminho da trajetória (frações do slide, relativo à posição original — FORMATO §7). */
  readonly path?: string;
}

/** Uma direção (ou variante) das Opções de Efeito. */
export interface PresetDirection {
  readonly subtype: number;
  readonly label: string;
}

export type PresetFamily = 'entr' | 'emph' | 'exit' | 'path' | 'media';

export interface PresetDef {
  /** ID estável no editor (`entr.fade`). */
  readonly key: string;
  readonly class: EffectClass;
  /** `presetId` do PowerPoint (trajetórias: `null` = qualquer). */
  readonly presetId: number | null;
  /** Nome como no PowerPoint em português ("Voar para Dentro"). */
  readonly label: string;
  readonly family: PresetFamily;
  /** Duração padrão de um efeito novo (ms; 0 = sem duração, como Aparecer). */
  readonly defaultDur: Ms;
  /** A duração não se edita (Aparecer/Desaparecer/Pausar). */
  readonly fixedDur?: boolean;
  readonly defaultSubtype?: number;
  /** Opções de Efeito (direção) — o subtipo do PowerPoint. */
  readonly directions?: readonly PresetDirection[];
  /** Padrões de nível de efeito de um efeito novo (como o PowerPoint cria). */
  readonly effectDefaults?: Pick<Effect, 'accel' | 'decel'>;
  /** Só para objetos de mídia. */
  readonly media?: boolean;
  build(p: PresetParams): Behavior[];
  read(e: Effect): PresetParams | null;
}

// ---------------------------------------------------------------------------
// Peças dos comportamentos (exatamente como o importador grava o XML do PowerPoint)
// ---------------------------------------------------------------------------

const show = (): Behavior => ({
  type: 'set',
  attr: 'style.visibility',
  to: 'visible',
  delay: 0,
  dur: 1,
  fill: 'hold',
});

/** O `set hidden` do fim de uma saída: 1 ms antes do fim, como o PowerPoint grava. */
const hideAt = (d: Ms): Behavior => ({
  type: 'set',
  attr: 'style.visibility',
  to: 'hidden',
  delay: Math.max(0, d - 1),
  dur: 1,
  fill: 'hold',
});

/** `p:anim` com dois quadros-chave. `entrance` = `fill: hold` (as saídas gravam sem `fill`). */
function anim(
  attr: string,
  from: number | string,
  to: number | string,
  dur: Ms,
  opts: { hold: boolean; additive?: boolean },
): Behavior {
  return {
    type: 'anim',
    attr,
    calc: 'lin',
    valueType: 'num',
    delay: 0,
    dur,
    ...(opts.hold ? { fill: 'hold' as const } : {}),
    ...(opts.additive ? { additive: 'base' as const } : {}),
    keyframes: [
      { t: 0, value: from },
      { t: 1, value: to },
    ],
  };
}

const filter = (name: string, transition: 'in' | 'out', dur: Ms): Behavior => ({
  type: 'animEffect',
  filter: name,
  transition,
  delay: 0,
  dur,
});

/** Duração lida do 1º comportamento do tipo pedido. */
function durOf(e: Effect, type: Behavior['type'], skip = 0): Ms | null {
  const list = e.behaviors.filter((b) => b.type === type);
  const b = list[skip];
  return b && typeof b.dur === 'number' ? b.dur : null;
}

// ---------------------------------------------------------------------------
// Direções
// ---------------------------------------------------------------------------

/** Voar: o subtipo é a borda de onde vem (entrada) ou para onde vai (saída) — bits 1 cima, 2 direita, 4 baixo, 8 esquerda. */
const FLY_IN_DIRECTIONS: readonly PresetDirection[] = [
  { subtype: 4, label: 'De Baixo' },
  { subtype: 12, label: 'De Baixo à Esquerda' },
  { subtype: 8, label: 'Da Esquerda' },
  { subtype: 9, label: 'De Cima à Esquerda' },
  { subtype: 1, label: 'De Cima' },
  { subtype: 3, label: 'De Cima à Direita' },
  { subtype: 2, label: 'Da Direita' },
  { subtype: 6, label: 'De Baixo à Direita' },
];

const FLY_OUT_DIRECTIONS: readonly PresetDirection[] = [
  { subtype: 4, label: 'Para Baixo' },
  { subtype: 12, label: 'Para Baixo à Esquerda' },
  { subtype: 8, label: 'Para a Esquerda' },
  { subtype: 9, label: 'Para Cima à Esquerda' },
  { subtype: 1, label: 'Para Cima' },
  { subtype: 3, label: 'Para Cima à Direita' },
  { subtype: 2, label: 'Para a Direita' },
  { subtype: 6, label: 'Para Baixo à Direita' },
];

/** Revelar (Wipe): o filtro diz a borda de onde vem (`wipe(left)` = da esquerda — dado dos jogos: subtipo 8). */
const WIPE_DIRECTIONS: readonly PresetDirection[] = [
  { subtype: 4, label: 'De Baixo' },
  { subtype: 8, label: 'Da Esquerda' },
  { subtype: 2, label: 'Da Direita' },
  { subtype: 1, label: 'De Cima' },
];
const WIPE_FILTER: Readonly<Record<number, string>> = {
  1: 'wipe(up)',
  2: 'wipe(right)',
  4: 'wipe(down)',
  8: 'wipe(left)',
};

const FLY_SUBTYPES = new Set(FLY_IN_DIRECTIONS.map((d) => d.subtype));

/** Ponto de partida (entrada) do Voar: fora da borda, pelo centro (`ppt_x/ppt_y` = centro). */
function flyEdge(subtype: number, bare: boolean): { x: string; y: string } {
  const p = bare ? '' : '#';
  const x = subtype & 8 ? `0-${p}ppt_w/2` : subtype & 2 ? `1+${p}ppt_w/2` : `${p}ppt_x`;
  const y = subtype & 1 ? `0-${p}ppt_h/2` : subtype & 4 ? `1+${p}ppt_h/2` : `${p}ppt_y`;
  return { x, y };
}

// ---------------------------------------------------------------------------
// Os presets
// ---------------------------------------------------------------------------

const entrance = (
  key: string,
  presetId: number,
  label: string,
  rest: Omit<PresetDef, 'key' | 'class' | 'presetId' | 'label' | 'family'>,
): PresetDef => ({
  key,
  class: 'entr',
  presetId,
  label,
  family: 'entr',
  ...rest,
});

const exit = (
  key: string,
  presetId: number,
  label: string,
  rest: Omit<PresetDef, 'key' | 'class' | 'presetId' | 'label' | 'family'>,
): PresetDef => ({
  key,
  class: 'exit',
  presetId,
  label,
  family: 'exit',
  ...rest,
});

export const PRESETS: readonly PresetDef[] = [
  entrance('entr.appear', 1, 'Aparecer', {
    defaultDur: 0,
    fixedDur: true,
    build: () => [show()],
    read: (e) => (e.behaviors.length === 1 ? { dur: 0 } : null),
  }),
  entrance('entr.fade', 10, 'Esmaecer', {
    defaultDur: 500,
    build: ({ dur }) => [show(), filter('fade', 'in', dur)],
    read: (e) => {
      const dur = durOf(e, 'animEffect');
      return dur === null ? null : { dur };
    },
  }),
  entrance('entr.flyIn', 2, 'Voar para Dentro', {
    defaultDur: 500,
    defaultSubtype: 4,
    directions: FLY_IN_DIRECTIONS,
    effectDefaults: { decel: 1 },
    build: ({ dur, subtype = 4 }) => {
      const from = flyEdge(subtype, false);
      return [
        show(),
        anim('ppt_x', from.x, '#ppt_x', dur, { hold: true, additive: true }),
        anim('ppt_y', from.y, '#ppt_y', dur, { hold: true, additive: true }),
      ];
    },
    read: (e) => {
      const dur = durOf(e, 'anim');
      const subtype = e.presetSubtype ?? 0;
      return dur === null || !FLY_SUBTYPES.has(subtype) ? null : { dur, subtype };
    },
  }),
  entrance('entr.zoom', 23, 'Zoom', {
    defaultDur: 500,
    defaultSubtype: 16,
    build: ({ dur }) => [
      show(),
      anim('ppt_w', 0, '#ppt_w', dur, { hold: true }),
      anim('ppt_h', 0, '#ppt_h', dur, { hold: true }),
    ],
    read: (e) => {
      const dur = durOf(e, 'anim');
      return dur === null ? null : { dur, subtype: e.presetSubtype ?? 16 };
    },
  }),
  entrance('entr.expand', 55, 'Expandir', {
    defaultDur: 500,
    build: ({ dur }) => [
      show(),
      anim('ppt_w', '#ppt_w*0.70', '#ppt_w', dur, { hold: true }),
      anim('ppt_h', '#ppt_h', '#ppt_h', dur, { hold: true }),
      filter('fade', 'in', dur),
    ],
    read: (e) => {
      const dur = durOf(e, 'anim');
      return dur === null ? null : { dur };
    },
  }),
  entrance('entr.wipe', 22, 'Revelar', {
    defaultDur: 500,
    defaultSubtype: 4,
    directions: WIPE_DIRECTIONS,
    build: ({ dur, subtype = 4 }) => [show(), filter(WIPE_FILTER[subtype] ?? 'wipe(down)', 'in', dur)],
    read: (e) => {
      const dur = durOf(e, 'animEffect');
      const subtype = e.presetSubtype ?? 0;
      return dur === null || !WIPE_FILTER[subtype] ? null : { dur, subtype };
    },
  }),
  entrance('entr.spinner', 49, 'Girador', {
    defaultDur: 750,
    effectDefaults: { decel: 1 },
    build: ({ dur }) => [
      show(),
      anim('ppt_w', 0, '#ppt_w', dur, { hold: true }),
      anim('ppt_h', 0, '#ppt_h', dur, { hold: true }),
      anim('style.rotation', 360, 0, dur, { hold: true }),
      filter('fade', 'in', dur),
    ],
    read: (e) => {
      const dur = durOf(e, 'anim');
      return dur === null ? null : { dur };
    },
  }),
  entrance('entr.ascend', 42, 'Ascender', {
    defaultDur: 500,
    build: ({ dur }) => [
      show(),
      filter('fade', 'in', dur),
      anim('ppt_x', '#ppt_x', '#ppt_x', dur, { hold: true }),
      anim('ppt_y', '#ppt_y+.1', '#ppt_y', dur, { hold: true }),
    ],
    read: (e) => {
      const dur = durOf(e, 'anim');
      return dur === null ? null : { dur };
    },
  }),
  entrance('entr.descend', 47, 'Descer', {
    defaultDur: 500,
    build: ({ dur }) => [
      show(),
      filter('fade', 'in', dur),
      anim('ppt_x', '#ppt_x', '#ppt_x', dur, { hold: true }),
      anim('ppt_y', '#ppt_y-.1', '#ppt_y', dur, { hold: true }),
    ],
    read: (e) => {
      const dur = durOf(e, 'anim');
      return dur === null ? null : { dur };
    },
  }),
  entrance('entr.compress', 50, 'Comprimir', {
    defaultDur: 500,
    effectDefaults: { decel: 1 },
    build: ({ dur }) => [
      show(),
      anim('ppt_w', '#ppt_w+.3', '#ppt_w', dur, { hold: true }),
      anim('ppt_h', '#ppt_h', '#ppt_h', dur, { hold: true }),
      filter('fade', 'in', dur),
    ],
    read: (e) => {
      const dur = durOf(e, 'anim');
      return dur === null ? null : { dur };
    },
  }),
  {
    key: 'emph.spin',
    class: 'emph',
    presetId: 8,
    label: 'Girar',
    family: 'emph',
    defaultDur: 2000,
    build: ({ dur, amount = 360 }) => [{ type: 'animRot', by: amount, delay: 0, dur, fill: 'hold' }],
    read: (e) => {
      const b = e.behaviors[0];
      return b?.type === 'animRot' && typeof b.dur === 'number' && typeof b.by === 'number'
        ? { dur: b.dur, amount: b.by }
        : null;
    },
  },
  {
    key: 'emph.teeter',
    class: 'emph',
    presetId: 32,
    label: 'Gangorra',
    family: 'emph',
    defaultDur: 1000,
    // 5 giros: +2° em 1/10, depois −4°, +4°, −4° e +2° em 2/10 cada, começando nos décimos pares
    build: ({ dur }) => {
      const u = dur / 10;
      const rot = (by: number, delay: number, d: number): Behavior => ({
        type: 'animRot',
        by,
        delay,
        dur: d,
        fill: 'hold',
      });
      return [rot(2, 0, u), rot(-4, 2 * u, 2 * u), rot(4, 4 * u, 2 * u), rot(-4, 6 * u, 2 * u), rot(2, 8 * u, 2 * u)];
    },
    read: (e) => {
      const last = e.behaviors[4];
      return e.behaviors.length === 5 && last && typeof last.dur === 'number' ? { dur: last.delay + last.dur } : null;
    },
  },
  exit('exit.disappear', 1, 'Desaparecer', {
    defaultDur: 0,
    fixedDur: true,
    build: () => [{ type: 'set', attr: 'style.visibility', to: 'hidden', delay: 0, dur: 1, fill: 'hold' }],
    read: (e) => (e.behaviors.length === 1 ? { dur: 0 } : null),
  }),
  exit('exit.fade', 10, 'Esmaecer', {
    defaultDur: 500,
    build: ({ dur }) => [filter('fade', 'out', dur), hideAt(dur)],
    read: (e) => {
      const dur = durOf(e, 'animEffect');
      return dur === null ? null : { dur };
    },
  }),
  exit('exit.flyOut', 2, 'Voar para Fora', {
    defaultDur: 500,
    defaultSubtype: 4,
    directions: FLY_OUT_DIRECTIONS,
    build: ({ dur, subtype = 4 }) => {
      const to = flyEdge(subtype, true);
      return [
        anim('ppt_x', 'ppt_x', to.x, dur, { hold: false, additive: true }),
        anim('ppt_y', 'ppt_y', to.y, dur, { hold: false, additive: true }),
        hideAt(dur),
      ];
    },
    read: (e) => {
      const dur = durOf(e, 'anim');
      const subtype = e.presetSubtype ?? 0;
      return dur === null || !FLY_SUBTYPES.has(subtype) ? null : { dur, subtype };
    },
  }),
  exit('exit.compress', 50, 'Comprimir', {
    defaultDur: 750,
    effectDefaults: { accel: 1 },
    build: ({ dur }) => [
      anim('ppt_w', 'ppt_w', 'ppt_w+.3', dur, { hold: false }),
      anim('ppt_h', 'ppt_h', 'ppt_h', dur, { hold: false }),
      filter('fade', 'out', dur),
      hideAt(dur),
    ],
    read: (e) => {
      const dur = durOf(e, 'anim');
      return dur === null ? null : { dur };
    },
  }),
  exit('exit.spinner', 49, 'Girador', {
    defaultDur: 750,
    effectDefaults: { accel: 1 },
    build: ({ dur }) => [
      anim('ppt_w', 'ppt_w', 0, dur, { hold: false }),
      anim('ppt_h', 'ppt_h', 0, dur, { hold: false }),
      anim('style.rotation', 0, 360, dur, { hold: false }),
      filter('fade', 'out', dur),
      hideAt(dur),
    ],
    read: (e) => {
      const dur = durOf(e, 'anim');
      return dur === null ? null : { dur };
    },
  }),
  exit('exit.contract', 55, 'Contrair', {
    defaultDur: 500,
    build: ({ dur }) => [
      anim('ppt_w', 'ppt_w', 'ppt_w*0.70', dur, { hold: false }),
      anim('ppt_h', 'ppt_h', 'ppt_h', dur, { hold: false }),
      filter('fade', 'out', dur),
      hideAt(dur),
    ],
    read: (e) => {
      const dur = durOf(e, 'anim');
      return dur === null ? null : { dur };
    },
  }),
  exit('exit.ascend', 47, 'Subir e Sumir', {
    defaultDur: 500,
    build: ({ dur }) => [
      filter('fade', 'out', dur),
      anim('ppt_x', 'ppt_x', 'ppt_x', dur, { hold: false }),
      anim('ppt_y', 'ppt_y', 'ppt_y-.1', dur, { hold: false }),
      hideAt(dur),
    ],
    read: (e) => {
      const dur = durOf(e, 'anim');
      return dur === null ? null : { dur };
    },
  }),
  {
    key: 'path',
    class: 'path',
    presetId: null,
    label: 'Trajetória',
    family: 'path',
    defaultDur: 2000,
    effectDefaults: { accel: 0.5, decel: 0.5 },
    build: ({ dur, path = 'M 0 0 L 0 0.25' }) => [
      { type: 'animMotion', path, origin: 'layout', pathEditMode: 'relative', delay: 0, dur, fill: 'hold' },
    ],
    read: (e) => {
      const b = e.behaviors[0];
      return b?.type === 'animMotion' && typeof b.dur === 'number' ? { dur: b.dur, path: b.path } : null;
    },
  },
  {
    key: 'media.play',
    class: 'media',
    presetId: 1,
    label: 'Reproduzir',
    family: 'media',
    defaultDur: 1,
    media: true,
    build: ({ dur }) => [{ type: 'cmd', cmdType: 'call', cmd: 'playFrom(0.0)', delay: 0, dur, fill: 'hold' }],
    read: (e) => {
      const dur = durOf(e, 'cmd');
      return dur === null ? null : { dur };
    },
  },
  {
    key: 'media.pause',
    class: 'media',
    presetId: 2,
    label: 'Pausar',
    family: 'media',
    defaultDur: 1,
    fixedDur: true,
    media: true,
    build: () => [{ type: 'cmd', cmdType: 'call', cmd: 'togglePause', delay: 0, dur: 1, fill: 'hold' }],
    read: () => ({ dur: 1 }),
  },
];

const BY_KEY = new Map(PRESETS.map((p) => [p.key, p] as const));

export function presetByKey(key: string): PresetDef | null {
  return BY_KEY.get(key) ?? null;
}

// ---------------------------------------------------------------------------
// Trajetórias: os nomes das Linhas
// ---------------------------------------------------------------------------

/** Linhas do PowerPoint (presetId → nome e caminho padrão de ¼ do slide). */
export const LINE_PATHS: readonly { presetId: number; label: string; path: string }[] = [
  { presetId: 42, label: 'Para Baixo', path: 'M 0 0 L 0 0.25' },
  { presetId: 35, label: 'Esquerda', path: 'M 0 0 L -0.25 0' },
  { presetId: 63, label: 'Direita', path: 'M 0 0 L 0.25 0' },
  { presetId: 64, label: 'Para Cima', path: 'M 0 0 L 0 -0.25' },
];

/** Nome de uma trajetória pelo `presetId`. */
export function pathLabel(presetId: number | undefined): string {
  if (!presetId) return 'Trajetória Personalizada';
  const line = LINE_PATHS.find((l) => l.presetId === presetId);
  return line ? `Linhas: ${line.label}` : 'Trajetória';
}

// ---------------------------------------------------------------------------
// Reconhecer um efeito
// ---------------------------------------------------------------------------

/** Igualdade estrutural (JSON): chaves com `undefined` contam como ausentes; a ordem das chaves não importa. */
export function sameValue(a: unknown, b: unknown): boolean {
  if (a === b) return true;
  if (typeof a !== 'object' || typeof b !== 'object' || a === null || b === null) return false;
  if (Array.isArray(a) !== Array.isArray(b)) return false;
  if (Array.isArray(a)) {
    const bb = b as unknown[];
    return a.length === bb.length && a.every((v, i) => sameValue(v, bb[i]));
  }
  const ra = a as Record<string, unknown>;
  const rb = b as Record<string, unknown>;
  const ka = Object.keys(ra).filter((k) => ra[k] !== undefined);
  const kb = Object.keys(rb).filter((k) => rb[k] !== undefined);
  return ka.length === kb.length && ka.every((k) => sameValue(ra[k], rb[k]));
}

export interface PresetMatch {
  readonly preset: PresetDef;
  readonly params: PresetParams;
}

const matchMemo = new WeakMap<Effect, PresetMatch | null>();

/**
 * O preset do efeito (com os parâmetros lidos) — ou `null` = **Personalizada** (efeito importado que
 * não casa com um modelo: só tempo/ordem editáveis). Casa quando o modelo, com os parâmetros lidos,
 * gera EXATAMENTE os comportamentos do efeito.
 */
export function matchPreset(e: Effect): PresetMatch | null {
  if (matchMemo.has(e)) return matchMemo.get(e) ?? null;
  let found: PresetMatch | null = null;
  for (const p of PRESETS) {
    if (p.class !== e.class) continue;
    if (p.presetId !== null && p.presetId !== (e.presetId ?? 0)) continue;
    const params = p.read(e);
    if (params && sameValue(p.build(params), e.behaviors)) {
      found = { preset: p, params };
      break;
    }
  }
  matchMemo.set(e, found);
  return found;
}

/** Nome do efeito no painel ("Voar para Dentro", "Zoom (por letra)", "Personalizada"). */
export function effectLabel(e: Effect): string {
  const m = matchPreset(e);
  let name = m ? (m.preset.family === 'path' ? pathLabel(e.presetId) : m.preset.label) : 'Personalizada';
  if (e.iterate?.type === 'letter') name += ' (por letra)';
  else if (e.iterate?.type === 'word') name += ' (por palavra)';
  return name;
}

/** Duração exibida de um efeito (ms): o "Duração" do PowerPoint = a do modelo ou a natural. */
export function effectDuration(e: Effect, natural: (b: readonly Behavior[]) => Ms): Ms {
  const m = matchPreset(e);
  if (m) return m.preset.fixedDur ? 0 : m.params.dur;
  return natural(e.behaviors);
}

// ---------------------------------------------------------------------------
// Galeria
// ---------------------------------------------------------------------------

/** Item da galeria Animação / Adicionar Animação. */
export interface GalleryItem {
  /** ID estável (`entr.fade`, `entr.typewriter`, `path.down`). */
  readonly id: string;
  readonly preset: PresetDef;
  readonly label: string;
  readonly family: PresetFamily;
  /** Parâmetros diferentes dos padrões do preset. */
  readonly params?: Partial<PresetParams>;
  /** `presetId` (Linhas). */
  readonly presetId?: number;
  /** Animação por letra/palavra (Máquina de Escrever). */
  readonly iterate?: Iterate;
  /** Só faz sentido em forma com texto. */
  readonly text?: boolean;
  readonly tip?: string;
}

function item(presetKey: string, extra: Partial<GalleryItem> = {}): GalleryItem {
  const preset = presetByKey(presetKey) as PresetDef;
  return { id: presetKey, preset, label: preset.label, family: preset.family, ...extra };
}

/** O typewriter dos jogos (SUB): Zoom por letra, 100 ms por letra, 10 % entre letras. */
export const TYPEWRITER_ITERATE: Iterate = { type: 'letter', interval: { fraction: 0.1 } };

export const GALLERY: readonly GalleryItem[] = [
  item('entr.appear'),
  item('entr.fade'),
  item('entr.flyIn'),
  item('entr.zoom'),
  item('entr.expand'),
  item('entr.wipe'),
  item('entr.spinner'),
  item('entr.ascend'),
  item('entr.descend'),
  item('entr.compress'),
  item('entr.zoom', {
    id: 'entr.typewriter',
    label: 'Máquina de Escrever',
    params: { dur: 100 },
    iterate: TYPEWRITER_ITERATE,
    text: true,
    tip: 'Zoom por letra (100 ms por letra, 10 % entre letras) — o texto aparece letra a letra.',
  }),
  item('emph.spin'),
  item('emph.teeter'),
  item('exit.disappear'),
  item('exit.fade'),
  item('exit.flyOut'),
  item('exit.compress'),
  item('exit.spinner'),
  item('exit.contract'),
  item('exit.ascend'),
  ...LINE_PATHS.map((l) =>
    item('path', {
      id: `path.${l.presetId}`,
      label: `Linhas: ${l.label}`,
      presetId: l.presetId,
      params: { path: l.path },
    }),
  ),
  item('media.play'),
  item('media.pause'),
];

const GALLERY_BY_ID = new Map(GALLERY.map((g) => [g.id, g] as const));

export function galleryItem(id: string): GalleryItem | null {
  return GALLERY_BY_ID.get(id) ?? null;
}

export const FAMILY_TITLES: Readonly<Record<PresetFamily, string>> = {
  entr: 'Entrada',
  emph: 'Ênfase',
  exit: 'Saída',
  path: 'Trajetórias de Animação',
  media: 'Mídia',
};

/**
 * O efeito novo de um item da galeria para um alvo (sem tempo: `start`/`delay` vêm do chamador).
 * `params` sobrepõe os do item (trocar o preset mantendo a duração, por exemplo).
 */
export function createEffect(
  target: Effect['target'],
  g: GalleryItem,
  over: Partial<PresetParams> = {},
): Omit<Effect, 'start' | 'delay'> {
  const p = g.preset;
  const params: PresetParams = {
    dur: p.defaultDur,
    ...(p.defaultSubtype !== undefined ? { subtype: p.defaultSubtype } : {}),
    ...g.params,
    ...over,
  };
  return {
    target,
    class: p.class,
    presetId: g.presetId ?? p.presetId ?? 0,
    presetSubtype: params.subtype ?? 0,
    ...p.effectDefaults,
    ...(g.iterate ? { iterate: g.iterate } : {}),
    behaviors: p.build(params),
  };
}

/** O item da galeria que corresponde a um efeito (para marcar na galeria). */
export function galleryItemOf(e: Effect): GalleryItem | null {
  const m = matchPreset(e);
  if (!m) return null;
  if (m.preset.family === 'path') return GALLERY.find((g) => g.presetId === e.presetId) ?? null;
  if (m.preset.key === 'entr.zoom' && e.iterate?.type === 'letter') return galleryItem('entr.typewriter');
  return galleryItem(m.preset.key);
}

// ---------------------------------------------------------------------------
// Trajetórias: inverter o sentido
// ---------------------------------------------------------------------------

/**
 * Inverte o sentido de um caminho M/L/C/Z ABSOLUTO (o que o PowerPoint grava): o objeto parte do
 * fim e volta pelo mesmo traçado. `null` = caminho com comandos relativos (não suportado).
 */
export function reversePath(d: string): string | null {
  if (/[mlcz]/.test(d)) return null;
  const tokens = d
    .trim()
    .split(/[\s,]+/)
    .filter(Boolean);
  type Seg = { cmd: 'L' | 'C'; pts: number[] };
  const subpaths: { start: [number, number]; segs: Seg[]; closed: boolean }[] = [];
  let cur: { start: [number, number]; segs: Seg[]; closed: boolean } | null = null;
  let i = 0;
  let cmd = '';
  const num = (): number => {
    const v = Number(tokens[i++]);
    if (!Number.isFinite(v)) throw new Error('número');
    return v;
  };
  try {
    while (i < tokens.length) {
      const t = tokens[i] as string;
      if (/^[MLCZ]$/.test(t)) {
        cmd = t;
        i++;
        if (cmd === 'Z') {
          if (cur) cur.closed = true;
          continue;
        }
      }
      if (cmd === 'M') {
        cur = { start: [num(), num()], segs: [], closed: false };
        subpaths.push(cur);
        cmd = 'L';
      } else if (cmd === 'L' && cur) cur.segs.push({ cmd: 'L', pts: [num(), num()] });
      else if (cmd === 'C' && cur) cur.segs.push({ cmd: 'C', pts: [num(), num(), num(), num(), num(), num()] });
      else return null;
    }
  } catch {
    return null;
  }
  const fmt = (n: number): string => String(Math.round(n * 1e6) / 1e6);
  const out: string[] = [];
  for (const sp of [...subpaths].reverse()) {
    const pts: [number, number][] = [sp.start];
    for (const s of sp.segs) pts.push([s.pts[s.pts.length - 2] as number, s.pts[s.pts.length - 1] as number]);
    const end = pts[pts.length - 1] as [number, number];
    out.push(`M ${fmt(end[0])} ${fmt(end[1])}`);
    for (let k = sp.segs.length - 1; k >= 0; k--) {
      const s = sp.segs[k] as Seg;
      const to = pts[k] as [number, number];
      if (s.cmd === 'L') out.push(`L ${fmt(to[0])} ${fmt(to[1])}`);
      else {
        const [c1x, c1y, c2x, c2y] = s.pts as [number, number, number, number];
        out.push(`C ${fmt(c2x)} ${fmt(c2y)} ${fmt(c1x)} ${fmt(c1y)} ${fmt(to[0])} ${fmt(to[1])}`);
      }
    }
    if (sp.closed) out.push('Z');
  }
  return out.join(' ');
}
