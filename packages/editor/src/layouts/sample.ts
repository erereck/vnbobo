/**
 * FALAS DE EXEMPLO de um layout (Slide Mestre — docs/PLANO_F5.md V05: "prévia com uma fala de exemplo de
 * cada comportamento, com as entradas tocando"). PURO: monta, só em memória, uma cena mínima que USA o
 * layout — base com um sprite (a âncora do balão) + 1 fala (ADV, balão, "Nome: fala") ou uma página de 3
 * falas (narração/chat) — e devolve o slide RESOLVIDO pelo formato (`resolveSlide`), com a máquina de
 * escrever e as entradas sintetizadas na timeline: o palco do Slide Mestre e a galeria desenham e tocam
 * o mesmo que o jogador veria. Nada disto entra no projeto.
 *
 * Personagens: os 2 primeiros do projeto com cor (falam com a cor e o retrato deles); sem eles, dois de
 * exemplo (sintéticos).
 */
import {
  resolveSlide,
  type Character,
  type LayoutDef,
  type Project,
  type ResolvedSlide,
  type SceneObject,
  type Slide,
  type SlideId,
} from '@vnbobo/format';

/** Personagens de exemplo (sintéticos) quando o projeto não tem dois com cor. */
export const SAMPLE_CHARACTERS: readonly Character[] = [
  { id: 'exemplo-a', name: 'Ana', color: '#D2486C', side: 'left' },
  { id: 'exemplo-b', name: 'Beto', color: '#2F78BE', side: 'right' },
];

const SAMPLE_TEXTS = [
  'Esta é uma fala de exemplo: o texto da fala aparece aqui.',
  'E esta é a resposta, do outro personagem.',
  'Uma terceira fala, para ver o acúmulo da página.',
];

const memo = new WeakMap<LayoutDef, { key: unknown[]; sample: LayoutSample }>();

/**
 * `layoutSample` memoizado pela referência do layout (imutável no documento) + personagens/palco/layouts:
 * a mesma amostra (mesmo slide) enquanto nada muda — as miniaturas da lista não remontam a cada desenho.
 */
export function cachedLayoutSample(
  project: Pick<Project, 'stage' | 'characters' | 'layouts'>,
  layout: LayoutDef,
): LayoutSample {
  const key = [project.stage, project.characters, project.layouts];
  const hit = memo.get(layout);
  if (hit && hit.key.every((k, i) => k === key[i])) return hit.sample;
  const sample = layoutSample(project, layout);
  memo.set(layout, { key, sample });
  return sample;
}

/** Prefixo dos IDs da cena de exemplo (nunca colide com o projeto: só existe em memória). */
const SAMPLE = 'amostra';

export interface LayoutSample {
  /** O slide resolvido da fala mais nova (o que o palco mostra e toca). */
  readonly slide: Slide;
  /** Todas as falas resolvidas, na ordem (chat/NVL: a página crescendo). */
  readonly steps: readonly ResolvedSlide[];
  /** Os personagens usados. */
  readonly characters: readonly Character[];
}

function charactersFor(project: Pick<Project, 'characters'>): readonly Character[] {
  const own = project.characters.filter((c) => c.color);
  return own.length >= 2
    ? own.slice(0, 2)
    : own.length === 1
      ? [own[0] as Character, SAMPLE_CHARACTERS[1] as Character]
      : SAMPLE_CHARACTERS;
}

/**
 * A cena de exemplo de `layout` (no palco do projeto). `lines` = quantas falas (padrão: 1 em ADV/balão/
 * inline, 3 em narração/chat).
 */
export function layoutSample(
  project: Pick<Project, 'stage' | 'characters' | 'layouts'>,
  layout: LayoutDef,
  lines?: number,
): LayoutSample {
  const behavior = layout.behavior ?? 'adv';
  const n = Math.max(1, lines ?? (behavior === 'nvl' || behavior === 'chat' ? 3 : 1));
  const characters = charactersFor(project);
  const stage = project.stage;
  const sprite: SceneObject = {
    id: `${SAMPLE}.s0/1`,
    name: 'Personagem',
    kind: 'shape',
    x: stage.w * 0.42,
    y: stage.h * 0.42,
    w: stage.w * 0.16,
    h: stage.h * 0.5,
    geometry: { preset: 'roundRect' },
    fill: { type: 'solid', color: '#FFFFFF33' },
    line: { width: 1.5, fill: { type: 'solid', color: '#FFFFFF99' } },
  };
  const base: Slide = {
    id: `${SAMPLE}.s0`,
    hidden: false,
    background: {
      type: 'gradient',
      kind: 'linear',
      angle: 90,
      stops: [
        { pos: 0, color: '#5E6E8C' },
        { pos: 1, color: '#2B3346' },
      ],
    },
    objects: [sprite],
    advance: { onClick: false, tapAnywhere: true },
    layout: layout.id,
  };
  const slides = new Map<SlideId, Slide>([[base.id, base]]);
  let prev = base.id;
  const ids: SlideId[] = [];
  for (let i = 0; i < n; i++) {
    const who = characters[i % characters.length] as Character;
    const id: SlideId = `${SAMPLE}.s${i + 1}`;
    const s: Slide = {
      id,
      hidden: false,
      background: { type: 'none' },
      objects: [],
      advance: { onClick: false, tapAnywhere: true },
      inherits: { from: behavior === 'nvl' || behavior === 'chat' ? prev : base.id },
      line: {
        speaker: who.id,
        side: i % 2 ? 'right' : 'left',
        runs: [{ text: SAMPLE_TEXTS[i % SAMPLE_TEXTS.length] as string }],
        ...(behavior === 'balloon' ? { anchor: sprite.id } : {}),
      },
    };
    slides.set(id, s);
    ids.push(id);
    prev = id;
  }
  const others = (project.layouts ?? []).filter((l) => l.id !== layout.id);
  const ctx = { stage, characters, layouts: [...others, layout] };
  const lookup = (id: SlideId): Slide | undefined => slides.get(id);
  const steps = ids.map((id) => resolveSlide(ctx, id, lookup));
  return { slide: (steps[steps.length - 1] as ResolvedSlide).slide, steps, characters };
}
