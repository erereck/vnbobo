/**
 * Layouts padrão do gerador (ROTEIRO.md §10.3): `fala`, `narracao`, `pensamento`, `nvl`, `balao`, `chat`, `legenda`.
 * Fonte livre (Arimo, `@vnbobo/fonts`). Medidas para o palco 960 × 540, escaladas para outro tamanho. Só os usados
 * entram no projeto. Puro. Dono: F8.03a.
 */
import type { Color, LayoutDef, LayoutSlot, Paragraph, SceneObject, TextBody } from '@vnbobo/format';
import { SCREENPLAY_CONFIG } from './constants.ts';

export const DEFAULT_LAYOUT_IDS: readonly string[] = [
  'fala',
  'narracao',
  'pensamento',
  'nvl',
  'balao',
  'chat',
  'legenda',
];

interface TextOpts {
  readonly size: number;
  readonly color: Color;
  readonly bold?: boolean;
  readonly italic?: boolean;
  readonly align?: Paragraph['align'];
  readonly anchor?: TextBody['anchor'];
  readonly role: NonNullable<TextBody['role']>;
  readonly sample: string;
  readonly spaceAfter?: number;
  readonly autofit?: TextBody['autofit'];
}

function body(o: TextOpts): TextBody {
  return {
    insets: { l: 7.2, t: 3.6, r: 7.2, b: 3.6 },
    anchor: o.anchor ?? 't',
    wrap: true,
    autofit: o.autofit ?? 'none',
    paragraphs: [
      {
        ...(o.align ? { align: o.align } : {}),
        ...(o.spaceAfter ? { spaceAfter: { pt: o.spaceAfter } } : {}),
        runs: [
          {
            text: o.sample,
            font: SCREENPLAY_CONFIG.font,
            size: o.size,
            color: o.color,
            ...(o.bold ? { bold: true } : {}),
            ...(o.italic ? { italic: true } : {}),
          },
        ],
      },
    ],
    role: o.role,
  };
}

type Box = readonly [number, number, number, number];

function shape(
  id: string,
  name: string,
  b: Box,
  preset: string,
  fill: Color | null,
  extra: Partial<Extract<SceneObject, { kind: 'shape' }>> = {},
): SceneObject {
  return {
    id,
    name,
    kind: 'shape',
    x: b[0],
    y: b[1],
    w: b[2],
    h: b[3],
    geometry: { preset },
    fill: fill ? { type: 'solid', color: fill } : { type: 'none' },
    ...extra,
  } as SceneObject;
}

function advanceArrow(id: string, b: Box, color: Color): SceneObject {
  return shape(id, 'Avançar', b, 'triangle', color, { rot: 180 });
}

/** Constrói um layout padrão escalado para o palco `w × h`. */
function build(id: string, w: number, h: number): LayoutDef | undefined {
  const sx = w / SCREENPLAY_CONFIG.stage.w;
  const sy = h / SCREENPLAY_CONFIG.stage.h;
  const s = (b: Box): Box => [b[0] * sx, b[1] * sy, b[2] * sx, b[3] * sy];
  /** Tamanho de letra escalado com o palco (as medidas são do palco 960 × 540). */
  const f = (n: number): number => Math.round(n * sy * 100) / 100;
  const L = (n: number): string => `layout:${id}/${n}`;
  const slots: LayoutSlot[] = [];
  const objects: SceneObject[] = [];
  switch (id) {
    case 'fala':
    case 'narracao':
    case 'pensamento': {
      const light = id === 'pensamento';
      objects.push(
        shape(L(1), 'Caixa', s([40, 388, 880, 136]), 'roundRect', light ? '#F4F1EAE6' : '#14141CD9', {
          line: { width: 1.5, fill: { type: 'solid', color: light ? '#8C8577' : '#FFFFFF' } },
        }),
        shape(L(2), 'Texto', s([62, 408, 836, 100]), 'rect', null, {
          text: body({
            size: f(21),
            color: light ? '#2B2A33' : '#FFFFFF',
            italic: light,
            role: 'dialogue',
            sample: 'Texto da fala',
          }),
        }),
      );
      slots.push({ role: 'dialogue', object: L(2) }, { role: 'box', object: L(1), tint: 'line' });
      if (id !== 'narracao') {
        objects.push(
          shape(L(3), 'Nome', s([56, 360, 220, 36]), 'roundRect', '#444444', {
            text: body({
              size: f(19),
              color: '#FFFFFF',
              bold: true,
              align: 'ctr',
              anchor: 'ctr',
              role: 'speaker',
              sample: 'Nome',
            }),
          }),
        );
        slots.push({ role: 'speaker', object: L(3), tint: 'fill' });
      }
      objects.push(advanceArrow(L(4), s([890, 496, 16, 14]), light ? '#5A5466' : '#FFFFFF'));
      slots.push({ role: 'advance', object: L(4) });
      return {
        id,
        name: id === 'fala' ? 'Fala' : id === 'narracao' ? 'Narração' : 'Pensamento',
        behavior: 'adv',
        objects,
        slots,
        typewriter: { letterMs: 22 },
      };
    }
    case 'nvl':
      objects.push(
        shape(L(1), 'Página', s([0, 0, 960, 540]), 'rect', '#000000A6'),
        shape(L(2), 'Texto', s([90, 48, 780, 430]), 'rect', null, {
          text: body({ size: f(20), color: '#FFFFFF', role: 'dialogue', sample: 'Narração', spaceAfter: 10 }),
        }),
        advanceArrow(L(3), s([890, 500, 16, 14]), '#FFFFFF'),
      );
      slots.push({ role: 'dialogue', object: L(2) }, { role: 'box', object: L(1) }, { role: 'advance', object: L(3) });
      return { id, name: 'NVL', behavior: 'nvl', objects, slots, typewriter: { letterMs: 18 } };
    case 'balao':
      objects.push(
        shape(L(1), 'Balão', s([330, 40, 300, 100]), 'wedgeRoundRectCallout', '#FFFFFF', {
          line: { width: 2, fill: { type: 'solid', color: '#1A1A1A' } },
          text: body({ size: f(19), color: '#1A1A1A', align: 'ctr', anchor: 'ctr', role: 'dialogue', sample: 'Balão' }),
        }),
      );
      slots.push({ role: 'dialogue', object: L(1) });
      return { id, name: 'Balão', behavior: 'balloon', objects, slots, typewriter: { letterMs: 25 } };
    case 'chat':
      objects.push(
        shape(L(1), 'Celular', s([330, 20, 300, 500]), 'roundRect', '#111111'),
        shape(L(2), 'Mensagem', s([350, 420, 220, 60]), 'wedgeRoundRectCallout', '#2B2B2B', {
          text: body({ size: f(18), color: '#FFFFFF', role: 'dialogue', sample: 'Mensagem' }),
        }),
      );
      slots.push({ role: 'dialogue', object: L(2), tint: 'fill' }, { role: 'box', object: L(1) });
      return {
        id,
        name: 'Chat',
        behavior: 'chat',
        objects,
        slots,
        area: { x: 340 * sx, y: 40 * sy, w: 280 * sx, h: 460 * sy },
        gap: 8 * sy,
      };
    case 'legenda':
      objects.push(
        shape(L(1), 'Faixa', s([0, 18, 960, 64]), 'rect', '#00000080'),
        shape(L(2), 'Texto', s([80, 22, 800, 56]), 'rect', null, {
          text: body({
            size: f(19),
            color: '#FFFFFF',
            align: 'ctr',
            anchor: 'ctr',
            role: 'dialogue',
            sample: 'Legenda',
          }),
        }),
      );
      slots.push({ role: 'dialogue', object: L(2) }, { role: 'box', object: L(1) });
      return { id, name: 'Legenda', behavior: 'adv', objects, slots, typewriter: { letterMs: 20 } };
    default:
      return undefined;
  }
}

/** Layout padrão pelo ID (ou `undefined`). */
export function defaultLayout(
  id: string,
  w: number = SCREENPLAY_CONFIG.stage.w,
  h: number = SCREENPLAY_CONFIG.stage.h,
): LayoutDef | undefined {
  return build(id, w, h);
}
