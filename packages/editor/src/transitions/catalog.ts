/**
 * Catálogo das TRANSIÇÕES do editor (docs/EDITOR.md §10; dono: E10) — PURO (usado pelos comandos do
 * documento e pela faixa). Os tipos são os do formato (`TransitionType`); as exóticas importadas
 * (`other`) aparecem como "Outra (aproximada por Esmaecer)" e não se escolhem na galeria.
 *
 * Direções (`dir`) = sentido do MOVIMENTO, como o PowerPoint grava e o runtime desenha
 * (`runTransition`): Empurrar "De Baixo" = `u` (o slide novo sobe). Durações padrão de uma transição
 * NOVA = as do PowerPoint para Windows (gravadas como `msSource: 'explicit'`).
 */
import type { Ms, Transition, TransitionDir, TransitionType } from '@vnbobo/format';

export interface TransitionOption {
  readonly id: string;
  readonly label: string;
  /** O que a opção grava na transição. */
  readonly set: Partial<Pick<Transition, 'dir' | 'throughBlack' | 'morph'>>;
}

export interface TransitionKind {
  /** `none` = Nenhuma (sem `transition`). */
  readonly type: TransitionType | 'none';
  readonly label: string;
  readonly defaultMs: Ms;
  /** Opções de Efeito (a 1ª é a padrão de uma transição nova). */
  readonly options: readonly TransitionOption[];
  /** Duração não se edita (Nenhuma, Cortar). */
  readonly noDuration?: boolean;
  readonly tip?: string;
}

const dirs = (list: readonly [TransitionDir, string][]): TransitionOption[] =>
  list.map(([dir, label]) => ({ id: dir, label, set: { dir } }));

const FOUR: readonly [TransitionDir, string][] = [
  ['u', 'De Baixo'],
  ['r', 'Da Esquerda'],
  ['d', 'De Cima'],
  ['l', 'Da Direita'],
];

const EIGHT: readonly [TransitionDir, string][] = [
  ...FOUR,
  ['lu', 'Da Parte Inferior Direita'],
  ['ru', 'Da Parte Inferior Esquerda'],
  ['ld', 'Da Parte Superior Direita'],
  ['rd', 'Da Parte Superior Esquerda'],
];

export const TRANSITION_KINDS: readonly TransitionKind[] = [
  { type: 'none', label: 'Nenhuma', defaultMs: 0, options: [], noDuration: true, tip: 'Troca na hora (corte).' },
  {
    type: 'cut',
    label: 'Cortar',
    defaultMs: 0,
    noDuration: true,
    options: [
      { id: 'plain', label: 'Cortar', set: { throughBlack: false } },
      { id: 'black', label: 'Através do Preto', set: { throughBlack: true } },
    ],
  },
  {
    type: 'fade',
    label: 'Esmaecer',
    defaultMs: 700,
    options: [
      { id: 'smooth', label: 'Suavemente', set: { throughBlack: false } },
      { id: 'black', label: 'Através do Preto', set: { throughBlack: true } },
    ],
  },
  {
    type: 'morph',
    label: 'Transformar',
    defaultMs: 2000,
    tip: 'Objetos iguais nos dois slides (mesmo nome, imagem ou texto) andam e mudam de tamanho até o lugar novo.',
    options: [
      { id: 'object', label: 'Objetos', set: { morph: 'object' } },
      { id: 'word', label: 'Palavras', set: { morph: 'word' } },
      { id: 'char', label: 'Caracteres', set: { morph: 'char' } },
    ],
  },
  { type: 'push', label: 'Empurrar', defaultMs: 1000, options: dirs(FOUR) },
  { type: 'wipe', label: 'Revelar', defaultMs: 1000, options: dirs(FOUR) },
  {
    type: 'split',
    label: 'Dividir',
    defaultMs: 1500,
    options: dirs([
      ['vert', 'Vertical'],
      ['horz', 'Horizontal'],
    ]),
  },
  { type: 'cover', label: 'Cobrir', defaultMs: 1000, options: dirs(EIGHT) },
  { type: 'pull', label: 'Descobrir', defaultMs: 1000, options: dirs(EIGHT) },
  {
    type: 'zoom',
    label: 'Zoom',
    defaultMs: 500,
    options: dirs([
      ['in', 'Para Dentro'],
      ['out', 'Para Fora'],
    ]),
  },
  { type: 'dissolve', label: 'Dissolver', defaultMs: 700, options: [] },
  { type: 'circle', label: 'Círculo', defaultMs: 2000, options: [] },
  { type: 'flash', label: 'Flash', defaultMs: 800, options: [] },
];

const BY_TYPE = new Map<string, TransitionKind>(TRANSITION_KINDS.map((k) => [k.type, k] as const));

/** O tipo no catálogo (`other` → `null`: não se escolhe, só aparece). */
export function transitionKind(type: TransitionType | 'none'): TransitionKind | null {
  return BY_TYPE.get(type) ?? null;
}

/** Nome da transição do slide ("Esmaecer", "Nenhuma", "Outra (aproximada por Esmaecer)"). */
export function transitionLabel(t: Transition | undefined): string {
  if (!t) return 'Nenhuma';
  if (t.type === 'other')
    return `Outra${t.original ? ` (${t.original.replace(/^p\d*:/, '')})` : ''} — aproximada por Esmaecer`;
  return transitionKind(t.type)?.label ?? t.type;
}

/** A opção de efeito em uso (ou `null`). */
export function currentOption(t: Transition | undefined): string | null {
  const kind = t ? transitionKind(t.type) : null;
  if (!t || !kind) return null;
  for (const o of kind.options) {
    const s = o.set;
    if (s.dir !== undefined && t.dir === s.dir) return o.id;
    if (s.morph !== undefined && (t.morph ?? 'object') === s.morph) return o.id;
    if (s.throughBlack !== undefined && !!t.throughBlack === s.throughBlack) return o.id;
  }
  return null;
}

/** Transição NOVA de um tipo (duração padrão do PowerPoint, 1ª opção). */
export function newTransition(type: TransitionType): Transition {
  const kind = transitionKind(type);
  const t: Transition = { type, ms: kind?.defaultMs ?? 700, msSource: 'explicit' };
  const first = kind?.options[0]?.set;
  if (first?.dir) t.dir = first.dir;
  return t;
}
