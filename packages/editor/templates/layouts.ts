/**
 * MODELOS DE LAYOUT DE JOGO (Slide Mestre de VN — docs/PLANO_F5.md V05; FORMATO §5.3.3). SINTÉTICOS e
 * MIT: recriam o ESTILO (forma, cor, posição, comportamento E a animação MEDIDA) dos kits de fala dos
 * jogos analisados — nenhuma imagem, fonte, texto ou nome dos jogos entra aqui (CLAUDE.md, inegociáveis
 * 2–4): as fontes são as livres de `@vnbobo/fonts` (Comic Relief, Caladea, Arimo, Nunito, Rubik), os
 * textos são de exemplo e os nomes dos modelos descrevem a FORMA.
 *
 * As animações saem da MESMA biblioteca do Painel de Animação (`src/animation/presets.ts`): o efeito por
 * letra (`typewriter.custom`) e as entradas (`entrances`) são os comportamentos que o PowerPoint grava,
 * reconhecidos pelo editor (`matchPreset`). Números conferidos contra a análise em
 * `test/layouts-models.test.ts` (tabela `MEASURED`, com a origem de cada um) e, com os jogos importados
 * em `local/`, contra os próprios projetos (`test/layouts-real.test.ts`, `skipIf`).
 *
 * | # | modelo | comportamento | animação medida (origem) |
 * |---|---|---|---|
 * | 1 | Caixa inclinada | adv | Zoom por letra, 100 ms, 10 % → 10 ms por letra (SUB estilo A) |
 * | 2 | Texto contornado | adv | nenhuma (SUB estilo B) |
 * | 3 | Balão | balloon | nenhuma (SUB estilo C) |
 * | 4 | Nome: fala | inline | nenhuma (SUB estilo D) |
 * | 5 | RPG clássico | adv | Revelar da esquerda, 500 ms, no texto (SUB estilo E) |
 * | 6 | Retrato e tecla | adv | Expandir por letra 250 ms a 10 % (25 ms) + "Z" esmaecendo 500 ms após o texto (Salve, padrão) |
 * | 7 | Julgamento | adv | moldura/faixa/retrato/nome esmaecendo 500 ms em 0/250/500/750 ms + a mesma máquina de escrever e "Z" (Salve, Class Trial) |
 * | 8 | Celular | adv | a mesma máquina de escrever e o ícone esmaecendo após o texto (Salve, celular) |
 * | 9 | Narração | nvl | a mesma máquina de escrever e "Z" (Salve, narração; a cascata diagonal das frases = diferença ACEITA, PLANO_F5 §6) |
 * | 10 | Pílula | adv | nenhuma (JANTAR: nenhuma animação nas falas) |
 * | 11 | Conversa | chat | Esmaecer 250 ms na mensagem nova (genérico, sem origem medida) |
 *
 * PURO (sem Node nem DOM): usado pelo editor (`src/layouts/models.ts`, galeria do Slide Mestre e
 * comando `layout.create`) e pelo gerador dos modelos do Novo projeto (`templates/generate.ts`).
 */
import type {
  Color,
  Fill,
  LayoutBehavior,
  LayoutDef,
  LayoutEffect,
  LayoutEntrance,
  LayoutId,
  LayoutSlot,
  LayoutTypewriter,
  Line,
  ObjectId,
  OuterShadow,
  Paragraph,
  RunStyle,
  SceneObject,
  ShapeObject,
  TextBody,
} from '@vnbobo/format';
import { createEffect, galleryItem } from '../src/animation/presets.ts';

/** Palco de referência dos modelos (pt). Outro palco: tudo é escalado (`scaleLayout`). */
export const MODEL_STAGE = { w: 960, h: 540 } as const;

/** Um modelo de layout (galeria do Slide Mestre). */
export interface LayoutModel {
  /** ID estável do modelo (sugestão de ID do layout criado — o comando garante que é único). */
  readonly id: string;
  /** Nome do layout criado (pt-BR, descreve a forma). */
  readonly name: string;
  /** Dica da galeria. */
  readonly description: string;
  readonly behavior: LayoutBehavior;
  /** Famílias de fonte (livres) usadas pelos textos do modelo. */
  readonly fonts: readonly string[];
  /** O layout, com os objetos `layout:<id>/<n>`, no palco de referência. */
  build(id: LayoutId): LayoutDef;
}

// ---------------------------------------------------------------------------
// Peças
// ---------------------------------------------------------------------------

const oid = (layout: LayoutId, n: number): ObjectId => `layout:${layout}/${n}`;

const solid = (color: Color): Fill => ({ type: 'solid', color });
const NONE: Fill = { type: 'none' };
const stroke = (width: number, color: Color): Line => ({ width, fill: { type: 'solid', color } });

interface TextOpts {
  font: string;
  size: number;
  color: Color;
  bold?: boolean;
  italic?: boolean;
  outline?: Line;
  align?: Paragraph['align'];
  anchor?: TextBody['anchor'];
  insets?: TextBody['insets'];
  autofit?: TextBody['autofit'];
  spaceAfter?: number;
  role?: TextBody['role'];
}

/** Corpo de texto com UM trecho (o modelo de estilo da vaga: 1º trecho do 1º parágrafo — FORMATO §5.3.2). */
function body(text: string, o: TextOpts): TextBody {
  const style: RunStyle = { font: o.font, size: o.size, color: o.color };
  if (o.bold) style.bold = true;
  if (o.italic) style.italic = true;
  if (o.outline) style.outline = o.outline;
  const para: Paragraph = { runs: [{ ...style, text }] };
  if (o.align && o.align !== 'l') para.align = o.align;
  if (o.spaceAfter) para.spaceAfter = { pt: o.spaceAfter };
  const out: TextBody = {
    insets: o.insets ?? { l: 7.2, t: 3.6, r: 7.2, b: 3.6 },
    anchor: o.anchor ?? 't',
    wrap: true,
    autofit: o.autofit ?? 'none',
    paragraphs: [para],
  };
  if (o.role) out.role = o.role;
  return out;
}

interface ShapeOpts {
  preset?: string;
  adjust?: Record<string, number>;
  fill?: Fill;
  line?: Line;
  shadow?: OuterShadow;
  rot?: number;
  text?: TextBody;
  geometry?: ShapeObject['geometry'];
}

function shape(
  layout: LayoutId,
  n: number,
  name: string,
  box: [number, number, number, number],
  o: ShapeOpts = {},
): ShapeObject {
  const [x, y, w, h] = box;
  const s: ShapeObject = {
    id: oid(layout, n),
    name,
    kind: 'shape',
    x,
    y,
    w,
    h,
    geometry:
      o.geometry ?? (o.adjust ? { preset: o.preset ?? 'rect', adjust: o.adjust } : { preset: o.preset ?? 'rect' }),
    fill: o.fill ?? NONE,
  };
  if (o.rot) s.rot = o.rot;
  if (o.line) s.line = o.line;
  if (o.shadow) s.effects = { outerShadow: o.shadow };
  if (o.text) s.text = o.text;
  return s;
}

const slot = (
  role: LayoutSlot['role'],
  object: ObjectId,
  extra: Pick<LayoutSlot, 'tint' | 'side'> = {},
): LayoutSlot => ({ role, object, ...extra });

/**
 * Efeito de layout a partir de um item da galeria do Painel de Animação (`entr.zoom`, `entr.expand`,
 * `entr.wipe`, `entr.fade`…) com a duração (e a direção) pedida — sem alvo nem tempo (`LayoutEffect`).
 */
export function galleryEffect(item: string, dur: number, subtype?: number): LayoutEffect {
  const g = galleryItem(item);
  if (!g) throw new Error(`Efeito inexistente na biblioteca: ${item}`);
  const {
    target: _t,
    iterate: _i,
    ...rest
  } = createEffect({ object: 'x' }, g, {
    dur,
    ...(subtype !== undefined ? { subtype } : {}),
  });
  return rest;
}

const fadeIn = (dur: number): LayoutEffect => galleryEffect('entr.fade', dur);

/** Tecla de avançar "Z" (caixinha escura com a letra e sombra para baixo). */
function zKey(layout: LayoutId, n: number, x: number, y: number): ShapeObject {
  return shape(layout, n, 'Tecla de avançar', [x, y, 30, 30], {
    preset: 'roundRect',
    fill: solid('#000000'),
    line: stroke(1, '#007AE5'),
    shadow: { color: '#007AE5', blur: 0, dist: 3, dir: 90 },
    text: body('Z', {
      font: 'Rubik',
      size: 18,
      color: '#007AE5',
      align: 'ctr',
      anchor: 'ctr',
      insets: { l: 0, t: 0, r: 0, b: 0 },
    }),
  });
}

/** Máquina de escrever "Expandir por letra, 250 ms a 10 %" (25 ms entre letras). */
const EXPAND_TYPEWRITER = (): LayoutTypewriter => ({ letterMs: 25, custom: galleryEffect('entr.expand', 250) });

/** Caixa levemente inclinada (quadrilátero livre, como a caixa desenhada à mão). */
const TILTED: ShapeObject['geometry'] = {
  custom: {
    paths: [
      {
        w: 1000,
        h: 1000,
        commands: [['M', 18, 0], ['L', 1000, 40], ['L', 982, 1000], ['L', 0, 960], ['Z']],
      },
    ],
  },
};

// ---------------------------------------------------------------------------
// Os modelos
// ---------------------------------------------------------------------------

export const LAYOUT_MODELS: readonly LayoutModel[] = [
  {
    id: 'caixa-inclinada',
    name: 'Caixa inclinada',
    description: 'Caixa inclinada na cor de quem fala, aba do nome e o texto saltando letra a letra (Zoom de 100 ms).',
    behavior: 'adv',
    fonts: ['Comic Relief'],
    build: (id) => {
      const objects: SceneObject[] = [
        shape(id, 1, 'Faixa', [0, 0, 960, 99], { fill: solid('#373763') }),
        shape(id, 2, 'Caixa', [159, 56, 643, 124], {
          geometry: TILTED,
          fill: solid('#0070C0'),
          line: stroke(6, '#FFFFFF'),
          shadow: { color: '#FFFFFF80', blur: 6, dist: 0, dir: 0 },
        }),
        shape(id, 3, 'Nome', [159, 16, 182, 35], {
          geometry: TILTED,
          fill: solid('#0070C0'),
          line: stroke(6, '#FFFFFF'),
          text: body('Nome', {
            font: 'Comic Relief',
            size: 18,
            color: '#FFFFFF',
            bold: true,
            italic: true,
            align: 'ctr',
            anchor: 'ctr',
          }),
        }),
        shape(id, 4, 'Texto', [162, 62, 639, 103], {
          text: body('Texto da fala', {
            font: 'Comic Relief',
            size: 20,
            color: '#FFFFFF',
            bold: true,
            align: 'ctr',
            anchor: 'ctr',
            insets: { l: 24, t: 6, r: 24, b: 6 },
            autofit: 'normal',
          }),
        }),
        shape(id, 5, 'Avançar', [864, 16, 78, 68], {
          preset: 'notchedRightArrow',
          fill: solid('#373763'),
          line: stroke(3, '#FFFFFF'),
        }),
      ];
      return {
        id,
        name: 'Caixa inclinada',
        behavior: 'adv',
        objects,
        slots: [
          slot('dialogue', oid(id, 4)),
          slot('box', oid(id, 2), { tint: 'fill' }),
          slot('speaker', oid(id, 3), { tint: 'fill' }),
          slot('advance', oid(id, 5)),
        ],
        typewriter: { letterMs: 10, custom: galleryEffect('entr.zoom', 100, 16) },
      };
    },
  },
  {
    id: 'texto-contornado',
    name: 'Texto contornado',
    description: 'Faixa escura embaixo, nome em cima de um traço fino e o texto com contorno.',
    behavior: 'adv',
    fonts: ['Caladea'],
    build: (id) => ({
      id,
      name: 'Texto contornado',
      behavior: 'adv',
      objects: [
        shape(id, 1, 'Faixa', [0, 404, 960, 136], {
          fill: {
            type: 'gradient',
            kind: 'linear',
            angle: 90,
            stops: [
              { pos: 0, color: '#1B1B3ACC' },
              { pos: 1, color: '#05051AF2' },
            ],
          },
        }),
        shape(id, 2, 'Traço', [93, 449, 169, 0], { preset: 'line', line: stroke(0.75, '#FFFFFF') }),
        shape(id, 3, 'Nome', [117, 416, 600, 32], {
          text: body('Nome', { font: 'Caladea', size: 20, color: '#DDDDDE' }),
        }),
        shape(id, 4, 'Texto', [93, 453, 773, 64], {
          text: body('Texto da fala', {
            font: 'Caladea',
            size: 20,
            color: '#F0F0EE',
            outline: stroke(1.5, '#443D9B'),
            autofit: 'normal',
          }),
        }),
        shape(id, 5, 'Avançar', [850, 506, 18, 12], {
          preset: 'triangle',
          rot: 180,
          fill: solid('#FFFFFF'),
          line: stroke(1.5, '#443D9B'),
        }),
      ],
      slots: [
        slot('dialogue', oid(id, 4)),
        slot('box', oid(id, 1)),
        slot('speaker', oid(id, 3)),
        slot('advance', oid(id, 5)),
      ],
    }),
  },
  {
    id: 'balao',
    name: 'Balão',
    description: 'Balão de fala com rabicho apontando para o personagem que fala (escolha o sprite na fala).',
    behavior: 'balloon',
    fonts: ['Arimo'],
    build: (id) => ({
      id,
      name: 'Balão',
      behavior: 'balloon',
      objects: [
        shape(id, 1, 'Balão', [75, 26, 260, 118], {
          preset: 'wedgeRoundRectCallout',
          fill: solid('#FFFFFF'),
          line: stroke(1.5, '#222222'),
          text: body('Texto da fala', {
            font: 'Arimo',
            size: 18,
            color: '#000000',
            align: 'ctr',
            anchor: 'ctr',
            autofit: 'normal',
          }),
        }),
      ],
      slots: [slot('dialogue', oid(id, 1))],
    }),
  },
  {
    id: 'nome-fala',
    name: 'Nome: fala',
    description: 'Uma caixa só, com o nome e a fala no mesmo texto ("Ana: oi!"), e a seta ao lado.',
    behavior: 'inline',
    fonts: ['Arimo'],
    build: (id) => ({
      id,
      name: 'Nome: fala',
      behavior: 'inline',
      objects: [
        shape(id, 1, 'Texto', [268, 449, 424, 61], {
          fill: solid('#4472C4'),
          line: stroke(1, '#2F528F'),
          text: body('Nome: texto da fala', {
            font: 'Arimo',
            size: 18,
            color: '#FFFFFF',
            anchor: 'ctr',
            autofit: 'normal',
          }),
        }),
        shape(id, 2, 'Avançar', [700, 458, 48, 42], {
          preset: 'rightArrow',
          fill: solid('#4472C4'),
          line: stroke(1, '#2F528F'),
        }),
      ],
      slots: [slot('dialogue', oid(id, 1)), slot('advance', oid(id, 2))],
    }),
  },
  {
    id: 'rpg',
    name: 'RPG clássico',
    description: 'Caixa arredondada, aba do nome, rótulo de comando e o texto revelado da esquerda (500 ms).',
    behavior: 'adv',
    fonts: ['Nunito'],
    build: (id) => ({
      id,
      name: 'RPG clássico',
      behavior: 'adv',
      objects: [
        shape(id, 1, 'Caixa', [216, 30, 528, 118], { preset: 'roundRect', fill: solid('#00000094') }),
        shape(id, 2, 'Nome', [224, 19, 119, 30], {
          preset: 'roundRect',
          fill: solid('#70AD47'),
          shadow: { color: '#5A8B39', blur: 0, dist: 3, dir: 90 },
          text: body('Nome', {
            font: 'Nunito',
            size: 10,
            color: '#FFFFFF',
            bold: true,
            align: 'ctr',
            anchor: 'ctr',
          }),
        }),
        shape(id, 3, 'Texto', [228, 51, 504, 76], {
          text: body('Texto da fala', { font: 'Nunito', size: 16, color: '#F2F2F2', autofit: 'normal' }),
        }),
        shape(id, 4, 'Rótulo de comando', [604, 124, 112, 20], {
          text: body('Ação ▸', { font: 'Nunito', size: 10, color: '#BFBFBF', align: 'r', anchor: 'ctr' }),
        }),
        shape(id, 5, 'Avançar', [722, 124, 12, 18], { preset: 'chevron', fill: solid('#FFFFFF') }),
      ],
      slots: [
        slot('dialogue', oid(id, 3)),
        slot('box', oid(id, 1)),
        slot('speaker', oid(id, 2), { tint: 'fill' }),
        slot('advance', oid(id, 5)),
      ],
      entrances: [{ object: oid(id, 3), effect: galleryEffect('entr.wipe', 500, 8) }],
    }),
  },
  {
    id: 'retrato-tecla',
    name: 'Retrato e tecla',
    description:
      'Caixa escura com retrato, nome e o texto letra a letra (Expandir de 250 ms); a tecla de avançar esmaece depois do texto.',
    behavior: 'adv',
    fonts: ['Rubik'],
    build: (id) => ({
      id,
      name: 'Retrato e tecla',
      behavior: 'adv',
      objects: [
        shape(id, 1, 'Caixa', [241, 405, 478, 121], {
          preset: 'roundRect',
          fill: solid('#000000CC'),
          line: stroke(1, '#01ADED'),
          shadow: { color: '#01ADED80', blur: 12, dist: 0, dir: 0 },
        }),
        shape(id, 2, 'Retrato', [262, 375, 61, 61], {
          preset: 'roundRect',
          fill: solid('#1A1A1A'),
          line: stroke(1, '#01ADED'),
        }),
        shape(id, 3, 'Nome', [328, 411, 304, 27], {
          text: body('Nome', { font: 'Rubik', size: 16, color: '#FFFFFF' }),
        }),
        shape(id, 4, 'Texto', [255, 444, 453, 72], {
          text: body('Texto da fala', { font: 'Rubik', size: 18, color: '#FFFFFF', autofit: 'normal' }),
        }),
        zKey(id, 5, 894, 469),
      ],
      slots: [
        slot('dialogue', oid(id, 4)),
        slot('box', oid(id, 1)),
        slot('speaker', oid(id, 3)),
        slot('portrait', oid(id, 2)),
        slot('advance', oid(id, 5)),
      ],
      typewriter: EXPAND_TYPEWRITER(),
      entrances: [{ object: oid(id, 5), effect: fadeIn(500), after: 'text' }],
    }),
  },
  {
    id: 'julgamento',
    name: 'Julgamento',
    description:
      'Faixa embaixo com o retrato grande à esquerda; moldura, faixa, retrato e nome entram em cascata (0, 250, 500 e 750 ms).',
    behavior: 'adv',
    fonts: ['Rubik'],
    build: (id) => {
      const cascade: LayoutEntrance[] = [1, 2, 3, 4].map((n, i) => ({
        object: oid(id, n),
        effect: fadeIn(500),
        ...(i ? { delayMs: i * 250 } : {}),
      }));
      return {
        id,
        name: 'Julgamento',
        behavior: 'adv',
        objects: [
          shape(id, 1, 'Moldura do retrato', [0, 0, 181, 349], { fill: solid('#2A0A0A'), line: stroke(2, '#B3262B') }),
          shape(id, 2, 'Faixa', [0, 349, 960, 191], {
            fill: {
              type: 'gradient',
              kind: 'linear',
              angle: 90,
              stops: [
                { pos: 0, color: '#2B2B2B' },
                { pos: 1, color: '#000000' },
              ],
            },
            line: stroke(2, '#B3262B'),
          }),
          shape(id, 3, 'Retrato', [2, 43, 177, 305], { fill: solid('#333333') }),
          shape(id, 4, 'Nome', [33, 347, 227, 36], {
            fill: solid('#B3262B'),
            text: body('Nome', { font: 'Rubik', size: 24, color: '#FFFFFF', bold: true, anchor: 'ctr' }),
          }),
          shape(id, 5, 'Texto', [27, 414, 905, 100], {
            text: body('Texto da fala', { font: 'Rubik', size: 28, color: '#FFFFFF', autofit: 'normal' }),
          }),
          zKey(id, 6, 893, 26),
        ],
        slots: [
          slot('dialogue', oid(id, 5)),
          slot('box', oid(id, 2)),
          slot('portrait', oid(id, 3)),
          slot('speaker', oid(id, 4)),
          slot('advance', oid(id, 6)),
        ],
        typewriter: EXPAND_TYPEWRITER(),
        entrances: [...cascade, { object: oid(id, 6), effect: fadeIn(500), after: 'text' }],
      };
    },
  },
  {
    id: 'celular',
    name: 'Celular',
    description:
      'Tela de celular: a fala no centro (uma por vez), o retrato de quem fala no aparelho e o ícone de avançar esmaecendo depois do texto.',
    behavior: 'adv',
    fonts: ['Rubik'],
    build: (id) => ({
      id,
      name: 'Celular',
      behavior: 'adv',
      objects: [
        shape(id, 1, 'Tela', [0, 0, 960, 540], {
          fill: {
            type: 'gradient',
            kind: 'linear',
            angle: 90,
            stops: [
              { pos: 0, color: '#3B1F5C' },
              { pos: 1, color: '#10203F' },
            ],
          },
        }),
        shape(id, 2, 'Aparelho', [761, 324, 86, 192], {
          preset: 'roundRect',
          fill: solid('#E0609A'),
          line: stroke(2, '#FFFFFF'),
        }),
        shape(id, 3, 'Retrato', [772, 339, 61, 78], { fill: solid('#000000') }),
        shape(id, 4, 'Texto', [267, 246, 427, 72], {
          text: body('Texto da fala', {
            font: 'Rubik',
            size: 20,
            color: '#00B0F0',
            align: 'ctr',
            autofit: 'normal',
          }),
        }),
        shape(id, 5, 'Ícone de avançar', [887, 426, 44, 86], {
          preset: 'roundRect',
          fill: solid('#222222'),
          line: stroke(2, '#FFFFFF'),
        }),
      ],
      slots: [slot('dialogue', oid(id, 4)), slot('portrait', oid(id, 3)), slot('advance', oid(id, 5))],
      typewriter: EXPAND_TYPEWRITER(),
      entrances: [{ object: oid(id, 5), effect: fadeIn(500), after: 'text' }],
    }),
  },
  {
    id: 'narracao',
    name: 'Narração',
    description:
      'Tela escura em que as frases da página se acumulam (cada fala nova embaixo, letra a letra); destaque de hora e lugar pela cor do trecho.',
    behavior: 'nvl',
    fonts: ['Rubik'],
    build: (id) => ({
      id,
      name: 'Narração',
      behavior: 'nvl',
      objects: [
        shape(id, 1, 'Fundo', [0, 0, 960, 540], { fill: solid('#000000') }),
        shape(id, 2, 'Página', [126, 100, 707, 380], {
          text: body('Narração', { font: 'Rubik', size: 18, color: '#FFFFFF', spaceAfter: 12 }),
        }),
        zKey(id, 3, 894, 469),
      ],
      slots: [slot('dialogue', oid(id, 2)), slot('advance', oid(id, 3))],
      typewriter: EXPAND_TYPEWRITER(),
      entrances: [{ object: oid(id, 3), effect: fadeIn(500), after: 'text' }],
    }),
  },
  {
    id: 'pilula',
    name: 'Pílula',
    description: 'Caixa em pílula com o contorno na cor de quem fala, etiqueta do nome, ícone do personagem e ▶.',
    behavior: 'adv',
    fonts: ['Nunito'],
    build: (id) => ({
      id,
      name: 'Pílula',
      behavior: 'adv',
      objects: [
        shape(id, 1, 'Caixa de fala', [221, 50, 518, 112], {
          preset: 'roundRect',
          adjust: { adj: 50000 },
          fill: solid('#00000080'),
          line: stroke(3, '#3366FF'),
          text: body('Texto da fala', {
            font: 'Nunito',
            size: 24,
            color: '#FFFFFF',
            bold: true,
            align: 'ctr',
            anchor: 'ctr',
            insets: { l: 28, t: 8, r: 28, b: 8 },
            autofit: 'normal',
          }),
        }),
        shape(id, 2, 'Nome', [269, 32, 150, 34], {
          preset: 'roundRect',
          adjust: { adj: 50000 },
          fill: solid('#3366FF'),
          text: body('Nome', { font: 'Nunito', size: 20, color: '#FFFFFF', bold: true, align: 'ctr', anchor: 'ctr' }),
        }),
        shape(id, 3, 'Avançar', [737, 89, 56, 32], { preset: 'triangle', rot: 90, fill: solid('#3366FF') }),
        shape(id, 4, 'Ícone', [233, 20, 77, 60], { fill: NONE }),
      ],
      slots: [
        slot('dialogue', oid(id, 1), { tint: 'line' }),
        slot('speaker', oid(id, 2), { tint: 'fill' }),
        slot('advance', oid(id, 3), { tint: 'fill' }),
        slot('portrait', oid(id, 4)),
      ],
    }),
  },
  {
    id: 'conversa',
    name: 'Conversa (chat)',
    description:
      'Conversa de celular: cada fala vira uma mensagem, as antigas sobem; as do lado direito ficam à direita.',
    behavior: 'chat',
    fonts: ['Nunito'],
    build: (id) => ({
      id,
      name: 'Conversa (chat)',
      behavior: 'chat',
      objects: [
        shape(id, 1, 'Celular', [330, 20, 300, 500], { preset: 'roundRect', fill: solid('#111111') }),
        shape(id, 2, 'Tela', [342, 52, 276, 440], { fill: solid('#ECE5DD') }),
        shape(id, 3, 'Mensagem', [352, 420, 200, 56], {
          preset: 'wedgeRoundRectCallout',
          fill: solid('#FFFFFF'),
          text: body('Mensagem', { font: 'Nunito', size: 14, color: '#111111', autofit: 'normal' }),
        }),
      ],
      slots: [slot('dialogue', oid(id, 3))],
      area: { x: 342, y: 52, w: 276, h: 440 },
      gap: 8,
      entrances: [{ object: oid(id, 3), effect: fadeIn(250) }],
    }),
  },
];

/**
 * "Caixa padrão" — o layout de um projeto NOVO (Novo layout no Slide Mestre; o modelo "Novela visual" do
 * Novo projeto): a mesma caixa da Fala v0 do modelo (caixa branca arredondada com o contorno na cor de
 * quem fala, nome em pílula na cor, ▶) e o texto letra a letra ("Aparecer" a cada 35 ms, como o modelo
 * da F4).
 */
export const BASIC_LAYOUT_MODEL: LayoutModel = {
  id: 'fala',
  name: 'Caixa padrão',
  description:
    'Caixa branca arredondada com o contorno na cor de quem fala, nome em pílula, ▶ e o texto letra a letra.',
  behavior: 'adv',
  fonts: ['Comic Relief'],
  build: (id) => ({
    id,
    name: 'Caixa padrão',
    behavior: 'adv',
    objects: [
      shape(id, 1, 'Caixa de fala', [40, 360, 880, 150], {
        preset: 'roundRect',
        adjust: { adj: 10000 },
        fill: solid('#FFFFFFEB'),
        line: stroke(3, '#555555'),
      }),
      shape(id, 2, 'Texto', [40, 360, 880, 150], {
        text: body('Texto da fala', {
          font: 'Comic Relief',
          size: 24,
          color: '#222222',
          insets: { l: 22, t: 26, r: 50, b: 14 },
          autofit: 'normal',
        }),
      }),
      shape(id, 3, 'Nome', [64, 336, 190, 44], {
        preset: 'roundRect',
        adjust: { adj: 30000 },
        fill: solid('#555555'),
        text: body('Nome', {
          font: 'Comic Relief',
          size: 22,
          color: '#FFFFFF',
          bold: true,
          align: 'ctr',
          anchor: 'ctr',
        }),
      }),
      shape(id, 4, 'Avançar', [878, 466, 26, 30], { preset: 'triangle', rot: 90, fill: solid('#555555') }),
    ],
    slots: [
      slot('dialogue', oid(id, 2)),
      slot('box', oid(id, 1), { tint: 'line' }),
      slot('speaker', oid(id, 3), { tint: 'fill' }),
      slot('advance', oid(id, 4), { tint: 'fill' }),
    ],
    typewriter: { letterMs: 35 },
  }),
};

/** Todos os modelos da galeria: a caixa padrão e os 11 estilos. */
export const GALLERY_MODELS: readonly LayoutModel[] = [BASIC_LAYOUT_MODEL, ...LAYOUT_MODELS];

/** O modelo pelo ID (`null` = inexistente). */
export function layoutModel(id: string): LayoutModel | null {
  return GALLERY_MODELS.find((m) => m.id === id) ?? null;
}

const round = (v: number): number => Math.round(v * 100) / 100;

/**
 * O layout de um modelo escalado para outro palco (pt): posição e tamanho dos objetos, a `area` do chat;
 * as fontes e os contornos pela menor das escalas (o texto não fica mais largo que a caixa).
 */
export function scaleLayout(layout: LayoutDef, stage: { w: number; h: number }): LayoutDef {
  const sx = stage.w / MODEL_STAGE.w;
  const sy = stage.h / MODEL_STAGE.h;
  if (Math.abs(sx - 1) < 1e-9 && Math.abs(sy - 1) < 1e-9) return layout;
  const s = Math.min(sx, sy);
  const scaleBody = (b: TextBody): TextBody => ({
    ...b,
    paragraphs: b.paragraphs.map((p) => ({ ...p, runs: p.runs.map((r) => ({ ...r, size: round(r.size * s) })) })),
  });
  const objects = (layout.objects ?? []).map((o) => {
    const out = { ...o, x: round(o.x * sx), y: round(o.y * sy), w: round(o.w * sx), h: round(o.h * sy) } as SceneObject;
    if (out.kind === 'shape') {
      if (out.text) out.text = scaleBody(out.text);
      if (out.line) out.line = { ...out.line, width: round(out.line.width * s) };
    }
    return out;
  });
  const out: LayoutDef = { ...layout, objects };
  if (layout.area)
    out.area = {
      x: round(layout.area.x * sx),
      y: round(layout.area.y * sy),
      w: round(layout.area.w * sx),
      h: round(layout.area.h * sy),
    };
  if (layout.gap !== undefined) out.gap = round(layout.gap * sy);
  return out;
}
