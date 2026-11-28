/**
 * Apoio dos testes da V07a (detecção da compactação): um projeto SINTÉTICO "como um importado" — cada
 * fala é um slide inteiro, com o palco (fundo, sprites) e o kit de fala (faixa, caixa colorida pela cor do
 * falante, etiqueta do nome, texto com máquina de escrever por letra, ▶ com `advance-button`) copiados
 * slide a slide, como o Ctrl+D do PowerPoint. Nada dos jogos (CLAUDE.md #3): nomes, textos, cores e
 * imagens inventados. O gerador com semente (`randomVnSpecs`) serve ao teste de propriedade.
 */
import {
  checkProjectIntegrity,
  createSlideResolver,
  FORMAT_ID,
  iterationUnits,
  validateProject,
  validateSectionFile,
  type Action,
  type AssetEntry,
  type Effect,
  type GroupObject,
  type ImageObject,
  type Project,
  type Run,
  type SceneObject,
  type SectionFile,
  type ShapeObject,
  type Slide,
  type SlideId,
  type TextBody,
} from '@vnbobo/format';
import { createRng } from '@vnbobo/runtime/core';
import { expect } from 'vitest';
import { applyProposal, type CompactionProposal } from '../src/compact/detect.ts';
import { createDoc, sectionFiles, type EditorDoc } from '../src/doc/model.ts';

export const CHAPTER = 'cap';
export const SECTION = 'conversa';

export const ASSET = {
  bg1: 'a1a1a1a1a1a1a1a1',
  bg2: 'a2a2a2a2a2a2a2a2',
  spriteA: 'b1b1b1b1b1b1b1b1',
  spriteB: 'b2b2b2b2b2b2b2b2',
  spriteC: 'b3b3b3b3b3b3b3b3',
  iconAna: 'c1c1c1c1c1c1c1c1',
  iconBeto: 'c2c2c2c2c2c2c2c2',
} as const;

export const SPEAKERS = {
  Ana: { color: '#D2486CBF', icon: ASSET.iconAna },
  Beto: { color: '#2F6FDBBF', icon: ASSET.iconBeto },
  '???': { color: '#777777BF', icon: ASSET.iconBeto },
} as const;
export type SpeakerName = keyof typeof SPEAKERS;

/** Cor da caixa na narração (sem etiqueta). */
export const NARRATION_COLOR = '#333333BF';

export interface SpriteSpec {
  x?: number;
  y?: number;
  flipH?: boolean;
  asset?: string;
}

export interface SlideSpec {
  /** `beat` = sem caixa de fala (encenação); `minigame` = fica de fora. */
  kind?: 'dialogue' | 'beat' | 'minigame';
  /** `null` = narração (sem etiqueta). */
  speaker?: SpeakerName | null;
  text?: string;
  /** Trechos da fala (no lugar de `text`): estilo por cima do estilo da fala. */
  runs?: { text: string; style?: Partial<Run> }[];
  /** Tamanho da fonte da fala (padrão 20; menor = "encolhida à mão"). */
  fontSize?: number;
  /** Fundo (objeto de tela cheia). */
  bg?: 'bg1' | 'bg2';
  /** Sprites (ausente = no lugar padrão; `null` = não está). */
  a?: SpriteSpec | null;
  b?: SpriteSpec | null;
  /** Sprite extra, por cima do palco (antes do kit). */
  c?: SpriteSpec | null;
  /** Ícone do falante na caixa (imagem no kit). */
  icon?: boolean;
  /** O ícone RECORTADO (a vaga de retrato não reproduz: fica no palco do slide). */
  iconCrop?: boolean;
  typewriter?: boolean;
  /** Transição Morph (senão esmaecer de 100 ms). */
  morph?: boolean;
  /** Kit e sprites colados de novo: shapeIds e nomes automáticos com outros números. */
  renumber?: boolean;
  onEnter?: Action[];
  /** `visibleWhen` no sprite A (lê o mundo). */
  aVisibleWhen?: string;
  /** Identidade do sprite B. */
  bIdentity?: string;
  /** Um 2º parágrafo na fala (a fala não representa). */
  secondParagraph?: string;
  /** Sprite C por CIMA da caixa (desenhado depois do kit). */
  cOnTop?: boolean;
  /**
   * Sinal de avanço "Z" que ENTRA (esmaecer de 500 ms) quando o texto acaba, `cue` ms depois do fim da
   * máquina de escrever (ausente = sem o sinal).
   */
  cue?: number;
}

const STAGE = { w: 960, h: 540 };
const TEXT_STYLE = {
  font: 'Comic Relief',
  generic: 'cursive' as const,
  size: 20,
  color: '#FFFFFF',
  bold: true,
  lang: 'pt-BR',
};
const LABEL_STYLE = {
  font: 'Comic Relief',
  generic: 'cursive' as const,
  size: 18,
  color: '#FFFFFF',
  bold: true,
  italic: true,
  lang: 'pt-BR',
};

function image(id: string, name: string, x: number, y: number, w: number, h: number, asset: string): ImageObject {
  return {
    id,
    name,
    kind: 'image',
    x,
    y,
    w,
    h,
    image: { asset },
    origin: { name, element: 'pic', shapeId: shapeIdOf(id) },
  };
}

function shapeIdOf(id: string): number {
  return Number(id.split('/')[1]);
}

function body(paragraphs: TextBody['paragraphs'], extra: Partial<TextBody> = {}): TextBody {
  return {
    insets: { l: 22.68, t: 0, r: 22.68, b: 0 },
    anchor: 'ctr',
    wrap: true,
    autofit: 'none',
    paragraphs,
    ...extra,
  };
}

function shape(
  id: string,
  name: string,
  x: number,
  y: number,
  w: number,
  h: number,
  extra: Partial<ShapeObject>,
): ShapeObject {
  return {
    id,
    name,
    kind: 'shape',
    x,
    y,
    w,
    h,
    geometry: { preset: 'rect' },
    fill: { type: 'none' },
    origin: { name, element: 'sp', shapeId: shapeIdOf(id) },
    ...extra,
  };
}

function typewriter(target: string): Effect {
  return {
    id: 5,
    target: { object: target },
    class: 'entr',
    presetId: 23,
    presetSubtype: 16,
    start: 'with',
    delay: 0,
    iterate: { type: 'letter', interval: { fraction: 0.1 } },
    behaviors: [
      { type: 'set', attr: 'style.visibility', to: 'visible', delay: 0, dur: 1, fill: 'hold' },
      {
        type: 'anim',
        attr: 'ppt_w',
        calc: 'lin',
        valueType: 'num',
        delay: 0,
        dur: 100,
        fill: 'hold',
        keyframes: [
          { t: 0, value: 0 },
          { t: 1, value: '#ppt_w' },
        ],
      },
    ],
  };
}

/** "Esmaecer" de 500 ms (entrada), começando `delay` ms depois do início do grupo. */
function cueEffect(target: string, delay: number): Effect {
  return {
    id: 6,
    target: { object: target },
    class: 'entr',
    presetId: 10,
    presetSubtype: 0,
    start: 'after',
    delay,
    behaviors: [
      { type: 'set', attr: 'style.visibility', to: 'visible', delay: 0, dur: 1, fill: 'hold' },
      { type: 'animEffect', transition: 'in', filter: 'fade', delay: 0, dur: 500 },
    ],
  };
}

/** Um slide "importado" a partir da especificação (IDs `<slide>/<shapeId>`, como o PowerPoint). */
export function vnSlide(id: SlideId, spec: SlideSpec): Slide {
  const k = spec.renumber ? 100 : 0;
  const n = (shapeId: number): string => `${id}/${shapeId + k}`;
  const auto = (base: string, num: number): string => `${base} ${num + k}`;
  const objects: SceneObject[] = [];
  objects.push(image(n(2), auto('Imagem', 1), 0, 0, STAGE.w, STAGE.h, ASSET[spec.bg ?? 'bg1']));
  const sprite = (s: SpriteSpec | null | undefined, num: number, dx: number, asset: string): SceneObject | null => {
    if (s === null) return null;
    const o = image(n(num), auto('Imagem', num - 1), s?.x ?? dx, s?.y ?? 260, 90, 150, s?.asset ?? asset);
    if (s?.flipH) o.flipH = true;
    return o;
  };
  const a = sprite(spec.a, 3, 300, ASSET.spriteA);
  if (a && spec.aVisibleWhen) a.visibleWhen = spec.aVisibleWhen;
  const b = sprite(spec.b, 4, 560, ASSET.spriteB);
  if (b && spec.bIdentity) b.identity = spec.bIdentity;
  const c = spec.c !== undefined ? sprite(spec.c ?? {}, 5, 700, ASSET.spriteC) : null;
  for (const o of [a, b, spec.cOnTop ? null : c]) if (o) objects.push(o);
  const kind = spec.kind ?? 'dialogue';
  if (kind !== 'beat') {
    const speaker = spec.speaker === undefined ? 'Ana' : spec.speaker;
    const color = speaker ? SPEAKERS[speaker].color : NARRATION_COLOR;
    objects.push(shape(n(6), auto('Retângulo', 5), 0, 441, STAGE.w, 99, { fill: { type: 'solid', color: '#373763' } }));
    objects.push(
      shape(n(7), auto('Retângulo', 6), 158, 390, 643, 124, {
        geometry: { preset: 'roundRect' },
        fill: { type: 'solid', color },
        line: { width: 4, fill: { type: 'solid', color: '#FFFFFF' } },
      }),
    );
    if (speaker)
      objects.push(
        shape(n(8), auto('Retângulo', 7), 158, 351, 182, 35, {
          geometry: { preset: 'roundRect' },
          fill: { type: 'solid', color },
          text: body([{ align: 'ctr', runs: [{ ...LABEL_STYLE, text: speaker }], endStyle: LABEL_STYLE }], {
            insets: { l: 7.2, t: 3.6, r: 7.2, b: 3.6 },
            role: 'speaker',
          }),
        }),
      );
    const style = { ...TEXT_STYLE, size: spec.fontSize ?? 20 };
    const runs: Run[] = spec.runs
      ? spec.runs.map((r) => ({ ...style, ...r.style, text: r.text }))
      : [{ ...style, text: spec.text ?? 'Uma fala de teste.' }];
    const paragraphs: TextBody['paragraphs'] = [{ align: 'ctr', runs, endStyle: style }];
    if (spec.secondParagraph)
      paragraphs.push({ align: 'ctr', runs: [{ ...style, text: spec.secondParagraph }], endStyle: style });
    objects.push(
      shape(n(9), 'Fala', 162, 400, 639, 103, {
        fill: { type: 'solid', color: '#00000000' },
        text: body(paragraphs, { role: 'dialogue' }),
      }),
    );
    if (spec.icon && speaker) {
      const icon = image(n(13), auto('Imagem', 12), 170, 300, 60, 60, SPEAKERS[speaker].icon);
      if (spec.iconCrop) icon.image = { ...icon.image, crop: { l: 0.1, t: 0, r: 0, b: 0 } };
      objects.push(icon);
    }
    const next: GroupObject = {
      id: n(10),
      name: auto('Agrupar', 9),
      kind: 'group',
      x: 848,
      y: 455,
      w: 94,
      h: 68,
      origin: { name: auto('Agrupar', 9), element: 'grpSp', shapeId: 10 + k },
      children: [
        shape(n(11), auto('Seta', 10), 16, 0, 78, 68, {
          geometry: { preset: 'notchedRightArrow' },
          fill: { type: 'solid', color: '#373763' },
          on: { click: [{ do: 'next' }] },
          tags: ['advance-button'],
          ui: true,
        }),
        shape(n(12), auto('Triângulo', 11), -10, 22, 44, 23, {
          rot: 90,
          geometry: { preset: 'triangle' },
          fill: { type: 'solid', color: '#373763' },
          on: { click: [{ do: 'next' }] },
          tags: ['advance-button'],
          ui: true,
        }),
      ],
    };
    objects.push(next);
  }
  if (spec.cOnTop && c) objects.push(c);
  const zId = n(14);
  if (kind === 'dialogue' && spec.cue !== undefined)
    objects.push(shape(zId, auto('Retângulo', 13), 870, 400, 30, 30, { fill: { type: 'solid', color: '#FFFFFF' } }));
  const slide: Slide = {
    id,
    hidden: false,
    kind: kind === 'beat' ? 'cutscene' : kind,
    background: { type: 'solid', color: '#FFFFFF' },
    objects,
    advance:
      kind === 'beat'
        ? { onClick: false, afterMs: 0 }
        : { onClick: false, tapAnywhere: true, tapActions: [{ do: 'next' }] },
    transition: spec.morph ? { type: 'morph', ms: 1000, morph: 'object' } : { type: 'fade', ms: 100 },
  };
  if (kind === 'dialogue' && spec.typewriter !== false)
    slide.timeline = { main: [{ trigger: 'auto', effects: [typewriter(n(9))] }], build: { [n(9)]: { animBg: true } } };
  if (kind === 'dialogue' && spec.cue !== undefined && slide.timeline) {
    // fim do texto = (letras − 1) × 10 ms (10 % de 100 ms) + 100 ms
    const box = objects.find((o) => o.id === n(9)) as ShapeObject;
    const end = (iterationUnits(box.text?.paragraphs ?? [], 'letter').length - 1) * 10 + 100;
    slide.timeline.main[0]?.effects.push(cueEffect(zId, end + spec.cue));
  }
  if (kind === 'minigame') slide.challenge = { title: 'Desafio', onWin: [{ do: 'next' }], onLose: [{ do: 'next' }] };
  if (spec.onEnter) slide.onEnter = spec.onEnter;
  return slide;
}

const imageAsset = (id: string): AssetEntry => ({
  kind: 'image',
  mime: 'image/png',
  file: `assets/${id}.png`,
  bytes: 100,
  w: 10,
  h: 10,
  originalName: `${id}.png`,
  origin: [{ file: `${id}.png` }],
});

export interface VnOptions {
  /** Personagens já no projeto. */
  characters?: Project['characters'];
  /** Seções extras (antes da principal): `[id, specs]`. */
  extraSections?: [string, SlideSpec[]][];
}

/** Projeto "importado" com uma seção (e extras), todas carregadas. */
export function vnProject(
  specs: readonly SlideSpec[],
  opts: VnOptions = {},
): { project: Project; files: SectionFile[] } {
  const sections: [string, SlideSpec[]][] = [...(opts.extraSections ?? []), [SECTION, [...specs]]];
  let next = 1;
  const files: SectionFile[] = sections.map(([section, list]) => ({
    format: FORMAT_ID,
    chapter: CHAPTER,
    section,
    slides: list.map((s) => vnSlide(`${CHAPTER}.s${next++}`, s)),
  }));
  const first = files[0]?.slides[0]?.id as SlideId;
  const project: Project = {
    format: FORMAT_ID,
    id: 'compacta',
    title: 'Compactação (sintético)',
    stage: STAGE,
    start: first,
    chapters: [
      {
        id: CHAPTER,
        title: 'Capítulo',
        start: first,
        sections: files.map((f) => ({
          id: f.section,
          title: f.section,
          file: `chapters/${CHAPTER}/${f.section}.json`,
          slides: f.slides.map((s) => s.id),
        })),
      },
    ],
    variables: [],
    tables: [],
    tracks: [],
    characters: opts.characters ?? [],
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
      preload: { slidesAhead: 3, maxDecodedMB: 150 },
    },
    assets: Object.fromEntries(Object.values(ASSET).map((a) => [a, imageAsset(a)])),
  };
  return { project, files };
}

export function vnDoc(specs: readonly SlideSpec[], opts: VnOptions = {}): EditorDoc {
  const { project, files } = vnProject(specs, opts);
  return createDoc(project, files);
}

/**
 * O documento depois da proposta é VÁLIDO (projeto, seções com `{ f5: 'accept' }`), ÍNTEGRO (nenhum erro
 * de integridade) e TODO slide resolve sem `InheritanceError`.
 */
export function expectProposalSound(doc: EditorDoc, proposal: CompactionProposal): EditorDoc {
  const after = applyProposal(doc, proposal);
  const pv = validateProject(after.project);
  expect(pv.ok ? [] : pv.errors.slice(0, 5)).toEqual([]);
  const files = sectionFiles(after);
  for (const f of files) {
    const r = validateSectionFile(f, { f5: 'accept' });
    expect(r.ok ? [] : r.errors.slice(0, 5)).toEqual([]);
  }
  const errors = checkProjectIntegrity(after.project, files).filter((i) => i.severity === 'error');
  expect(errors.slice(0, 5)).toEqual([]);
  const ctx = { stage: after.project.stage, characters: after.project.characters, layouts: after.project.layouts };
  const resolver = createSlideResolver((id) => after.slides[id]);
  for (const id of Object.keys(after.slides)) expect(() => resolver.resolve(ctx, id)).not.toThrow();
  return after;
}

// ---------------------------------------------------------------------------
// Gerador com semente (teste de propriedade)
// ---------------------------------------------------------------------------

const LINES = ['Oi.', 'Tudo bem?', 'Vamos lá!', 'Que dia estranho...', 'Olha aquilo ali.', 'Hmm.', 'Não sei não.'];

/**
 * Seção sorteada: cenas (fundo + sprites) com falas e passos; o palco muda às vezes no meio (sprite anda,
 * vira, sai, entra por cima), o falante troca, a fala tem ênfase, fonte encolhida, outra fonte, dois
 * parágrafos; ícone do falante (às vezes recortado); kits colados de novo (IDs e nomes automáticos novos); ações de MUNDO de outros slides
 * (`hide`/`setPos`/`setText` por ID, `visible()` num `visibleWhen`, identidade), minigames no meio.
 */
export function randomVnSpecs(seed: number, count = 40): { specs: SlideSpec[]; world: (ids: SlideId[]) => void } {
  const rng = createRng(`v07a-${seed}`);
  const specs: SlideSpec[] = [];
  let bg: 'bg1' | 'bg2' = 'bg1';
  let ax = 300;
  let bx = 560;
  let speaker: SpeakerName | null = 'Ana';
  let renumber = false;
  let icon = rng.next() < 0.5;
  let typewriterOn = true;
  let cueOn = rng.next() < 0.5;
  for (let i = 0; i < count; i++) {
    const r = rng.next();
    if (r < 0.06) {
      bg = bg === 'bg1' ? 'bg2' : 'bg1';
      ax = rng.int(100, 400);
      typewriterOn = rng.next() < 0.8;
      cueOn = rng.next() < 0.5;
    }
    if (rng.next() < 0.1) ax += rng.int(-60, 60);
    if (rng.next() < 0.08) bx += rng.int(-60, 60);
    if (rng.next() < 0.3) speaker = rng.pick<SpeakerName | null>(['Ana', 'Beto', null, '???']);
    if (rng.next() < 0.05) renumber = !renumber;
    if (rng.next() < 0.05) icon = !icon;
    const kind: SlideSpec['kind'] = rng.next() < 0.12 ? 'beat' : rng.next() < 0.03 ? 'minigame' : 'dialogue';
    const spec: SlideSpec = {
      kind,
      speaker,
      bg,
      a: rng.next() < 0.05 ? null : { x: ax, flipH: rng.next() < 0.1 },
      b: { x: bx },
      renumber,
      icon,
      typewriter: typewriterOn && rng.next() < 0.95,
      morph: kind === 'beat' && rng.next() < 0.6,
    };
    if (icon && rng.next() < 0.05) spec.iconCrop = true;
    if (cueOn) spec.cue = rng.next() < 0.1 ? rng.pick([50, 300]) : 0;
    if (rng.next() < 0.12) spec.c = { x: rng.int(600, 800) };
    if (spec.c && rng.next() < 0.3) spec.cOnTop = true;
    const t = rng.pick(LINES);
    const v = rng.next();
    if (v < 0.1) spec.runs = [{ text: 'Isso é ' }, { text: 'sério', style: { italic: true } }, { text: '.' }];
    else if (v < 0.15) {
      spec.fontSize = 16;
      spec.text = `${t} ${t} ${t}`;
    } else if (v < 0.19) spec.runs = [{ text: t }, { text: ' (outra fonte)', style: { font: 'Arimo' } }];
    else if (v < 0.22) {
      spec.text = t;
      spec.secondParagraph = 'E mais uma coisa.';
    } else spec.text = t;
    if (rng.next() < 0.06) spec.bIdentity = `${CHAPTER}:B`;
    specs.push(spec);
  }
  // ações de mundo: alvos sorteados em outros slides, depois que os IDs existem
  const world = (ids: SlideId[]): void => {
    for (let i = 0; i < specs.length; i++) {
      if (rng.next() > 0.12) continue;
      const target = rng.int(0, ids.length - 1);
      const spec = specs[target] as SlideSpec;
      const k = spec.renumber ? 100 : 0;
      // só objetos que existem no original (o sprite A pode ter saído)
      const tid = `${ids[target]}/${(spec.a === null ? 4 : rng.pick([3, 4])) + k}`;
      const which = rng.next();
      const action: Action =
        which < 0.4
          ? { do: 'hide', targets: [tid] }
          : which < 0.7
            ? { do: 'setPos', target: tid, x: '100', y: '100' }
            : which < 0.85
              ? { do: 'hide', targets: [{ identity: `${CHAPTER}:B` }] }
              : { do: 'show', targets: [tid] };
      const at = specs[i] as SlideSpec;
      at.onEnter = [...(at.onEnter ?? []), action];
      if (rng.next() < 0.3) (specs[rng.int(0, specs.length - 1)] as SlideSpec).aVisibleWhen = `visible("${tid}")`;
    }
  };
  return { specs, world };
}

/**
 * A seção sorteada pronta (as ações de mundo já com os IDs), em `sections` seções seguidas do mesmo capítulo
 * (os mesmos slides, na mesma ordem: `cap.s1`…; a navegação sequencial atravessa as seções).
 */
export function randomVnDoc(seed: number, count = 40, sections = 1): EditorDoc {
  const { specs, world } = randomVnSpecs(seed, count);
  const ids = specs.map((_, i) => `${CHAPTER}.s${i + 1}`);
  world(ids);
  const size = Math.ceil(specs.length / Math.max(1, sections));
  const chunks: SlideSpec[][] = [];
  for (let i = 0; i < specs.length; i += size) chunks.push(specs.slice(i, i + size));
  const last = chunks.pop() ?? [];
  return vnDoc(last, { extraSections: chunks.map((c, i): [string, SlideSpec[]] => [`parte-${i + 1}`, c]) });
}
