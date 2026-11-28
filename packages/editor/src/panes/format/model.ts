/**
 * Modelo do FORMATAR (dono: E08): o que está selecionado (no slide VISTO) e os valores comuns que os
 * controles mostram — "misto" quando os objetos discordam, como o PowerPoint deixa a caixa vazia.
 * Também as predefinições do Office (cores, espessuras, tracejados, sombras, brilho, bordas suaves,
 * reflexo, recolorir, correções, transparência) e as contas de cor.
 */
import type {
  ColorOp,
  Color,
  Effects,
  Fill,
  Line,
  LineDashPreset,
  ObjectId,
  OuterShadow,
  Reflection,
  SlideId,
} from '@vnbobo/format';
import type { EditorEnv } from '../../app/env.tsx';
import { formatTargets } from '../../doc/commands/format.ts';
import type { EditorDoc } from '../../doc/model.ts';
import { readObject, viewSlide, type ReadonlyObject } from '../../doc/slide-view.ts';

// ---------------------------------------------------------------------------
// Seleção
// ---------------------------------------------------------------------------

/** Objetos selecionados no slide visto (na ordem da seleção). */
export function selectedObjects(
  doc: EditorDoc | null,
  slide: SlideId | null,
  ids: readonly ObjectId[],
): ReadonlyObject[] {
  if (!doc || !slide || !viewSlide(doc, slide)) return [];
  return ids.flatMap((id) => readObject(doc, slide, id) ?? []);
}

export function selectionOf(env: EditorEnv): {
  doc: EditorDoc | null;
  slide: SlideId | null;
  objects: ReadonlyObject[];
} {
  const s = env.store.getState();
  return {
    doc: s.doc,
    slide: s.selection.slide,
    objects: selectedObjects(s.doc, s.selection.slide, s.selection.objects),
  };
}

/** Folhas formatáveis (forma/imagem/mídia; grupos expandidos) da seleção. */
export function paintTargets(env: EditorEnv): ReadonlyObject[] {
  const s = env.store.getState();
  if (!s.doc || !s.selection.slide) return [];
  return formatTargets(s.doc, s.selection.slide, s.selection.objects, ['shape', 'image', 'media']);
}

export const isImage = (o: ReadonlyObject): boolean => o.kind === 'image';
export const isAudio = (o: ReadonlyObject): boolean => o.kind === 'media' && o.media.type === 'audio';

/** As imagens selecionadas (diretas). */
export function selectedImages(env: EditorEnv): ReadonlyObject[] {
  return selectionOf(env).objects.filter(isImage);
}

/** A ÚNICA mídia de áudio selecionada (ou `null`). */
export function selectedAudio(env: EditorEnv): ReadonlyObject | null {
  const { objects } = selectionOf(env);
  return objects.length === 1 && objects[0] && isAudio(objects[0]) ? objects[0] : null;
}

// ---------------------------------------------------------------------------
// Valores comuns
// ---------------------------------------------------------------------------

/** Igualdade por JSON (os valores do formato são JSON puro). */
const same = (a: unknown, b: unknown): boolean => JSON.stringify(a) === JSON.stringify(b);

/** O valor de todos (ou `'mixed'` quando discordam; `undefined` sem objetos). */
export function common<T>(items: readonly ReadonlyObject[], get: (o: ReadonlyObject) => T): T | 'mixed' | undefined {
  if (!items.length) return undefined;
  const first = get(items[0] as ReadonlyObject);
  return items.every((o) => same(get(o), first)) ? first : 'mixed';
}

/** Preenchimento de um objeto como a interface mostra (imagem/mídia sem `fill` = nenhum). */
export function fillOf(o: ReadonlyObject): Fill {
  if (o.kind === 'shape') return o.fill as Fill;
  if (o.kind === 'image' || o.kind === 'media') return (o.fill as Fill | undefined) ?? { type: 'none' };
  return { type: 'none' };
}

export function lineOf(o: ReadonlyObject): Line | null {
  return 'line' in o && o.line ? (o.line as Line) : null;
}

export function effectsOf(o: ReadonlyObject): Effects {
  return 'effects' in o && o.effects ? (o.effects as Effects) : {};
}

// ---------------------------------------------------------------------------
// Cores
// ---------------------------------------------------------------------------

/** Cores do Tema (Office) e Cores Padrão — as duas linhas da paleta do PowerPoint. */
export const THEME_COLORS: readonly [Color, string][] = [
  ['#FFFFFF', 'Branco, Plano de Fundo 1'],
  ['#000000', 'Preto, Texto 1'],
  ['#E7E6E6', 'Cinza Claro, Plano de Fundo 2'],
  ['#44546A', 'Azul Acinzentado, Texto 2'],
  ['#4472C4', 'Azul, Ênfase 1'],
  ['#ED7D31', 'Laranja, Ênfase 2'],
  ['#A5A5A5', 'Cinza, Ênfase 3'],
  ['#FFC000', 'Ouro, Ênfase 4'],
  ['#5B9BD5', 'Azul Médio, Ênfase 5'],
  ['#70AD47', 'Verde, Ênfase 6'],
];
export const STANDARD_COLORS: readonly [Color, string][] = [
  ['#C00000', 'Vermelho Escuro'],
  ['#FF0000', 'Vermelho'],
  ['#FFC000', 'Laranja'],
  ['#FFFF00', 'Amarelo'],
  ['#92D050', 'Verde Claro'],
  ['#00B050', 'Verde'],
  ['#00B0F0', 'Azul Claro'],
  ['#0070C0', 'Azul'],
  ['#002060', 'Azul Escuro'],
  ['#7030A0', 'Roxo'],
];

/** `#RRGGBB` (6 dígitos, maiúsculas) de uma cor do formato. */
export const rgbOf = (c: Color): string => c.slice(0, 7).toUpperCase();

/** Transparência (0..1) de uma cor `#RRGGBBAA` (o PowerPoint mostra 0 % = opaca). */
export function transparencyOf(c: Color): number {
  if (c.length < 9) return 0;
  return Math.round((1 - parseInt(c.slice(7, 9), 16) / 255) * 100) / 100;
}

/** Cor do formato com a transparência (0..1): opaca = `#RRGGBB`. */
export function withTransparency(c: Color, t: number): Color {
  const rgb = rgbOf(c);
  const a = Math.round((1 - Math.max(0, Math.min(1, t))) * 255);
  return a >= 255 ? rgb : `${rgb}${a.toString(16).padStart(2, '0').toUpperCase()}`;
}

/** Cor digitada/escolhida (`#abc`, `#aabbcc`, `aabbcc`) → `#AABBCC` (ou `null`). */
export function parseColor(text: string): Color | null {
  const t = text.trim().replace(/^#/, '');
  if (/^[0-9a-f]{3}$/i.test(t)) return `#${[...t].map((c) => c + c).join('')}`.toUpperCase();
  if (/^[0-9a-f]{6}$/i.test(t)) return `#${t}`.toUpperCase();
  return null;
}

/** Cor mais clara/escura (variações do gradiente "Claro"/"Escuro"). */
export function shade(c: Color, k: number): Color {
  const rgb = rgbOf(c);
  const ch = [1, 3, 5].map((i) => parseInt(rgb.slice(i, i + 2), 16));
  const out = ch.map((v) => Math.round(k >= 0 ? v + (255 - v) * k : v * (1 + k)));
  return `#${out.map((v) => Math.max(0, Math.min(255, v)).toString(16).padStart(2, '0')).join('')}`.toUpperCase();
}

// ---------------------------------------------------------------------------
// Predefinições do Office
// ---------------------------------------------------------------------------

/** Espessura (Contorno da Forma › Espessura), em pt. */
export const LINE_WEIGHTS: readonly number[] = [0.25, 0.5, 0.75, 1, 1.5, 2.25, 3, 4.5, 6];

/** Traços (Contorno da Forma › Traços). `solid` = sem a chave. */
export const LINE_DASHES: readonly [LineDashPreset, string][] = [
  ['solid', 'Sólido'],
  ['sysDot', 'Ponto Redondo'],
  ['sysDash', 'Ponto Quadrado'],
  ['dash', 'Traço'],
  ['dashDot', 'Traço Ponto'],
  ['lgDash', 'Traço Longo'],
  ['lgDashDot', 'Traço Longo Ponto'],
  ['lgDashDotDot', 'Traço Longo Ponto Ponto'],
];

/** Setas (Contorno da Forma › Setas): ponta no início (`head`) e no fim (`tail`). */
export const ARROW_PRESETS: readonly { id: string; label: string; head?: Line['head']; tail?: Line['tail'] }[] = [
  { id: 'none', label: 'Sem Setas' },
  { id: 'end', label: 'Seta no Fim', tail: { type: 'triangle' } },
  { id: 'start', label: 'Seta no Início', head: { type: 'triangle' } },
  { id: 'both', label: 'Setas nas Duas Pontas', head: { type: 'triangle' }, tail: { type: 'triangle' } },
  { id: 'endOval', label: 'Seta no Fim e Círculo no Início', head: { type: 'oval' }, tail: { type: 'triangle' } },
  { id: 'stealth', label: 'Seta Aberta no Fim', tail: { type: 'arrow' } },
];

/** Sombra Externa (Efeitos › Sombra): direção (graus, 0 = direita) de cada predefinição. */
export const SHADOW_PRESETS: readonly { id: string; label: string; shadow: OuterShadow }[] = [
  ['br', 'Deslocamento: Inferior Direito', 45],
  ['b', 'Deslocamento: Inferior', 90],
  ['bl', 'Deslocamento: Inferior Esquerdo', 135],
  ['r', 'Deslocamento: Direita', 0],
  ['c', 'Deslocamento: Centro', -1],
  ['l', 'Deslocamento: Esquerda', 180],
  ['tr', 'Deslocamento: Superior Direito', 315],
  ['t', 'Deslocamento: Superior', 270],
  ['tl', 'Deslocamento: Superior Esquerdo', 225],
].map(([id, label, dir]) => ({
  id: id as string,
  label: label as string,
  shadow:
    dir === -1
      ? { color: '#00000066', blur: 5, dist: 0, dir: 0, sx: 1.02, sy: 1.02 }
      : { color: '#00000066', blur: 4, dist: 3, dir: dir as number },
}));

/** Brilho (Efeitos › Brilho): tamanhos do Office (pt) e a transparência padrão (60 %). */
export const GLOW_SIZES: readonly number[] = [5, 8, 11, 18];
export const GLOW_TRANSPARENCY = 0.6;

/** Bordas Suaves (Efeitos › Bordas Suaves), em pt. */
export const SOFT_EDGES: readonly number[] = [1, 2.5, 5, 10, 25, 50];

const REFLECTION_BASE: Reflection = {
  blur: 0.5,
  startAlpha: 0.5,
  startPos: 0,
  endAlpha: 0.003,
  endPos: 0.35,
  dist: 0,
  dir: 90,
  fadeDir: 90,
  sx: 1,
  sy: -1,
  kx: 0,
  ky: 0,
  align: 'bl',
  rotateWithShape: false,
};

/** Reflexo (Efeitos › Reflexo): justo / meio / total, com o deslocamento de 0 pt. */
export const REFLECTION_PRESETS: readonly { id: string; label: string; reflection: Reflection }[] = [
  { id: 'tight', label: 'Reflexo Justo', reflection: { ...REFLECTION_BASE, endPos: 0.35 } },
  { id: 'half', label: 'Meio Reflexo', reflection: { ...REFLECTION_BASE, endPos: 0.55 } },
  { id: 'full', label: 'Reflexo Total', reflection: { ...REFLECTION_BASE, endPos: 0.9 } },
];

/** Transparência da Imagem (predefinições do PowerPoint). */
export const PICTURE_TRANSPARENCY: readonly number[] = [0, 0.15, 0.3, 0.5, 0.65, 0.8, 0.95];

/** Correções › Brilho/Contraste (−40 %…+40 %, como a grade 5 × 5 do PowerPoint). */
export const CORRECTION_STEPS: readonly number[] = [-0.4, -0.2, 0, 0.2, 0.4];

/** Recolorir (Cor da Imagem): as predefinições sem cor do tema + as variações escuras do tema. */
export const RECOLOR_PRESETS: readonly { id: string; label: string; ops: ColorOp[] }[] = [
  { id: 'none', label: 'Sem Recolorir', ops: [] },
  { id: 'grayscale', label: 'Escala de Cinza', ops: [{ op: 'grayscale' }] },
  { id: 'sepia', label: 'Sépia', ops: [{ op: 'duotone', dark: '#3E2A14', light: '#F5E6C8' }] },
  { id: 'washout', label: 'Desbotar', ops: [{ op: 'lum', bright: 0.7, contrast: -0.7 }] },
  { id: 'bw25', label: 'Preto e Branco: 25%', ops: [{ op: 'biLevel', threshold: 0.25 }] },
  { id: 'bw50', label: 'Preto e Branco: 50%', ops: [{ op: 'biLevel', threshold: 0.5 }] },
  { id: 'bw75', label: 'Preto e Branco: 75%', ops: [{ op: 'biLevel', threshold: 0.75 }] },
  ...THEME_COLORS.slice(4).map(([c, name]) => ({
    id: `dark-${c}`,
    label: `${name.split(',')[0]}, Cor de Ênfase Escura`,
    ops: [{ op: 'duotone', dark: shade(c, -0.5), light: '#FFFFFF' } as ColorOp],
  })),
];

/** Operações de cor de uma imagem separadas por grupo (Cor / Correções / Cor Transparente). */
export function splitColorOps(ops: readonly ColorOp[] | undefined): {
  color: ColorOp[];
  lum: Extract<ColorOp, { op: 'lum' }> | null;
  transparent: Extract<ColorOp, { op: 'clrChange' }> | null;
  /** Efeitos Artísticos (27/10): grupo PRÓPRIO — o Recolorir troca `color` e não pode apagá-los. */
  artistic: Extract<ColorOp, { op: 'artistic' }>[];
} {
  const color: ColorOp[] = [];
  const artistic: Extract<ColorOp, { op: 'artistic' }>[] = [];
  let lum: Extract<ColorOp, { op: 'lum' }> | null = null;
  let transparent: Extract<ColorOp, { op: 'clrChange' }> | null = null;
  for (const o of ops ?? []) {
    if (o.op === 'lum' && !isWashout(o)) lum = o;
    else if (o.op === 'clrChange') transparent = o;
    else if (o.op === 'artistic') artistic.push(o);
    else color.push(o);
  }
  return { color, lum, transparent, artistic };
}

function isWashout(o: Extract<ColorOp, { op: 'lum' }>): boolean {
  return o.bright === 0.7 && o.contrast === -0.7;
}

/**
 * Junta os grupos de volta na ordem que o PowerPoint grava (cor transparente, cor, correções) e os ARTÍSTICOS por
 * último (o PowerPoint aplica o efeito artístico sobre a imagem corrigida — docs/EFEITOS_ARTISTICOS.md §1.1).
 */
export function joinColorOps(
  parts: Omit<ReturnType<typeof splitColorOps>, 'artistic'> & {
    artistic?: ReturnType<typeof splitColorOps>['artistic'];
  },
): ColorOp[] {
  return [
    ...(parts.transparent ? [parts.transparent] : []),
    ...parts.color,
    ...(parts.lum ? [parts.lum] : []),
    ...(parts.artistic ?? []),
  ];
}

/** Recolorir em uso (id da predefinição, `custom` para outra combinação). */
export function recolorIdOf(ops: readonly ColorOp[] | undefined): string {
  const { color } = splitColorOps(ops);
  return RECOLOR_PRESETS.find((p) => same(p.ops, color))?.id ?? 'custom';
}
