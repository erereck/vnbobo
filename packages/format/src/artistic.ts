/**
 * Efeitos Artísticos de imagem e Filtro do Slide (arquiteto, 27/10/2026 — `docs/EFEITOS_ARTISTICOS.md`).
 *
 * - **Efeito artístico** = `ColorOp { op: 'artistic' }` (`types/paint.ts`), ASSADO em pixels pelo mesmo caminho das
 *   outras operações de cor (build: `@vnbobo/assets` `applyColorOps`; editor: a mesma função no navegador). O player
 *   não muda. Aqui mora só a LISTA de IDs (o validador recusa ID desconhecido) e os limites; os kernels, nomes e
 *   parâmetros estão no registro `@vnbobo/assets/effects`.
 * - **Filtro do slide** = `Slide.filter` (`types/slide.ts`), desenhado AO VIVO pelo `@vnbobo/render` com CSS. Aqui
 *   moram os PRESETS e `resolveSlideFilter` (preset + ajustes finos → valores efetivos), a semântica que render,
 *   editor e verificador compartilham.
 *
 * Puro (sem Node, sem DOM).
 */
import type { SlideFilter, SlideFilterPresetId } from './types/slide.ts';

// ---------------------------------------------------------------------------
// Efeitos artísticos de imagem
// ---------------------------------------------------------------------------

/**
 * IDs ESTÁVEIS dos efeitos artísticos (kebab-case, sem acento). Nunca renomear nem reaproveitar: é dado gravado e
 * entra na chave da variante (`imageVariantKey`). Efeito NOVO = valor novo aqui + kernel no registro (um consumidor
 * antigo recusa o projeto, falha alta — regra da F8). Ordem = a da galeria (as 22 do PowerPoint primeiro, na ordem
 * da galeria do PowerPoint; depois as novas por categoria).
 */
export const ARTISTIC_EFFECT_IDS = [
  // ---- PowerPoint (22), na ordem da galeria "Efeitos Artísticos" ----
  'marker',
  'pencil-grayscale',
  'pencil-sketch',
  'line-drawing',
  'chalk-sketch',
  'paint-strokes',
  'paint-brush',
  'glow-diffused',
  'blur',
  'light-screen',
  'watercolor-sponge',
  'film-grain',
  'mosaic-bubbles',
  'glass',
  'cement',
  'texturizer',
  'crisscross-etching',
  'pastels-smooth',
  'plastic-wrap',
  'cutout',
  'photocopy',
  'glow-edges',
  // ---- Novos: traço (família pp-tracos) ----
  'charcoal',
  'woodcut',
  // ---- Novos: cinema e memória ----
  'sepia-memory',
  'old-photo',
  'noir',
  'vignette',
  'cinema-duotone',
  'faded-film',
  'tilt-shift',
  'motion-blur',
  'zoom-blur',
  'chromatic-aberration',
  'dreamy-glow',
  'light-rays',
  'water-ripple',
  // ---- Novos: retrô e digital ----
  'pixel-art',
  'dither-8bit',
  'game-boy',
  'crt',
  'vhs',
  'glitch',
  'halftone',
  'hologram',
  'night-vision',
  'thermal',
  'x-ray',
  'neon',
  'posterize',
  // ---- Novos: arte e especiais ----
  'oil-paint',
  'watercolor',
  'pointillism',
  'stained-glass',
  'cross-stitch',
  'blueprint',
  'comic',
  'manga',
  'pop-art',
  'silhouette',
  'sticker-outline',
  'outer-aura',
  'ghost',
  'swirl',
] as const;

export type ArtisticEffectId = (typeof ARTISTIC_EFFECT_IDS)[number];

const ARTISTIC_SET: ReadonlySet<string> = new Set(ARTISTIC_EFFECT_IDS);

/** Verdadeiro se `id` é um efeito artístico conhecido. */
export function isArtisticEffectId(id: unknown): id is ArtisticEffectId {
  return typeof id === 'string' && ARTISTIC_SET.has(id);
}

/** Limites do `ColorOp` `artistic` (o validador confere). */
export const ARTISTIC_LIMITS = Object.freeze({
  /** Efeitos artísticos EMPILHADOS numa mesma imagem (o PowerPoint deixa 1; a galeria troca, o painel empilha). */
  maxPerImage: 3,
  /** Parâmetros por efeito. */
  maxParams: 12,
  /** Nome de parâmetro: camelCase ASCII. */
  paramKeyRe: /^[a-z][A-Za-z0-9]{0,31}$/,
  /** Valor de texto de parâmetro (cor `#RRGGBB[AA]` ou nome de opção kebab-case). */
  paramTextRe: /^(#[0-9A-Fa-f]{6}([0-9A-Fa-f]{2})?|[a-z0-9]+(-[a-z0-9]+)*)$/,
  /** Semente: inteiro 0..2³¹−1. */
  seedMax: 0x7fffffff,
});

// ---------------------------------------------------------------------------
// Filtro do slide
// ---------------------------------------------------------------------------

/** IDs dos presets do Filtro do Slide (estáveis; ordem = a da galeria). */
export const SLIDE_FILTER_PRESET_IDS = [
  'memory',
  'flashback',
  'black-white',
  'noir',
  'dream',
  'night',
  'sunset',
  'cold',
  'tension',
  'horror',
  'vhs',
  'faded',
  'old-film',
  'trance',
] as const satisfies readonly SlideFilterPresetId[];

/** Valores EFETIVOS de um filtro do slide (tudo preenchido; neutros = sem efeito). */
export interface ResolvedSlideFilter {
  brightness: number;
  contrast: number;
  saturate: number;
  sepia: number;
  grayscale: number;
  hueRotate: number;
  invert: number;
  blur: number;
  tint: { color: string; amount: number; blend: NonNullable<SlideFilter['tint']>['blend'] } | null;
  vignette: { amount: number; color: string; size: number; softness: number } | null;
  grain: { amount: number; size: number; animated: boolean } | null;
  scanlines: { amount: number; spacing: number } | null;
  scope: 'stage' | 'all';
  intensity: number;
}

/** Ajustes de um preset (o mesmo vocabulário de `SlideFilter`, sem `preset`/`scope`/`intensity`). */
export type SlideFilterPresetValues = Omit<SlideFilter, 'preset' | 'scope' | 'intensity'>;

export interface SlideFilterPreset {
  id: SlideFilterPresetId;
  /** Nome pt-BR da interface. */
  label: string;
  /** Dica pt-BR (quando usar). */
  hint: string;
  values: SlideFilterPresetValues;
}

/** Presets pensados para visual novel. Tamanhos (`blur`, `scanlines.spacing`) em pt do palco. */
export const SLIDE_FILTER_PRESETS: readonly SlideFilterPreset[] = Object.freeze([
  {
    id: 'memory',
    label: 'Memória',
    hint: 'Lembrança calma: sépia leve, bordas suaves.',
    values: {
      sepia: 0.55,
      saturate: 0.85,
      brightness: 1.05,
      blur: 0.4,
      vignette: { amount: 0.45, color: '#2A1A0A', size: 0.55, softness: 0.6 },
    },
  },
  {
    id: 'flashback',
    label: 'Flashback',
    hint: 'Volta no tempo: dessaturado, claro e com granulação.',
    values: {
      grayscale: 0.6,
      contrast: 0.9,
      brightness: 1.12,
      vignette: { amount: 0.6, color: '#FFFFFF', size: 0.5, softness: 0.7 },
      grain: { amount: 0.2, size: 0.4, animated: true },
    },
  },
  {
    id: 'black-white',
    label: 'Preto e Branco',
    hint: 'Sem cor, contraste natural.',
    values: { grayscale: 1 },
  },
  {
    id: 'noir',
    label: 'Noir',
    hint: 'Preto e branco duro, sombras fortes.',
    values: {
      grayscale: 1,
      contrast: 1.45,
      brightness: 0.92,
      vignette: { amount: 0.7, color: '#000000', size: 0.45, softness: 0.55 },
      grain: { amount: 0.15, size: 0.35, animated: false },
    },
  },
  {
    id: 'dream',
    label: 'Sonho',
    hint: 'Etéreo: claro, rosado e um pouco desfocado.',
    values: {
      brightness: 1.12,
      saturate: 1.15,
      contrast: 0.9,
      blur: 0.8,
      tint: { color: '#FFC6E8', amount: 0.25, blend: 'screen' },
      vignette: { amount: 0.5, color: '#FFF4FB', size: 0.55, softness: 0.8 },
    },
  },
  {
    id: 'night',
    label: 'Noite',
    hint: 'Dia virando noite: escuro e azulado.',
    values: {
      brightness: 0.68,
      saturate: 0.7,
      contrast: 1.05,
      tint: { color: '#1C2E66', amount: 0.45, blend: 'multiply' },
      vignette: { amount: 0.5, color: '#000010', size: 0.5, softness: 0.6 },
    },
  },
  {
    id: 'sunset',
    label: 'Entardecer',
    hint: 'Calor de fim de tarde: laranja e dourado.',
    values: {
      saturate: 1.2,
      brightness: 1.03,
      tint: { color: '#FF9A3C', amount: 0.3, blend: 'soft-light' },
      vignette: { amount: 0.3, color: '#3A1500', size: 0.6, softness: 0.7 },
    },
  },
  {
    id: 'cold',
    label: 'Frio',
    hint: 'Inverno, tristeza, hospital: ciano e pálido.',
    values: {
      saturate: 0.75,
      brightness: 1.04,
      tint: { color: '#7FC8FF', amount: 0.28, blend: 'soft-light' },
    },
  },
  {
    id: 'tension',
    label: 'Tensão',
    hint: 'Algo vai dar errado: avermelhado e fechado.',
    values: {
      contrast: 1.3,
      saturate: 0.65,
      tint: { color: '#B01818', amount: 0.18, blend: 'multiply' },
      vignette: { amount: 0.75, color: '#140000', size: 0.4, softness: 0.5 },
    },
  },
  {
    id: 'horror',
    label: 'Terror',
    hint: 'Medo: esverdeado, granulado, quase sem cor.',
    values: {
      grayscale: 0.6,
      contrast: 1.5,
      brightness: 0.85,
      tint: { color: '#3D5C2A', amount: 0.3, blend: 'multiply' },
      vignette: { amount: 0.85, color: '#000000', size: 0.38, softness: 0.45 },
      grain: { amount: 0.3, size: 0.5, animated: true },
    },
  },
  {
    id: 'vhs',
    label: 'VHS',
    hint: 'Fita velha: linhas, ruído e cor estourada.',
    values: {
      saturate: 1.35,
      contrast: 1.1,
      blur: 0.35,
      scanlines: { amount: 0.25, spacing: 3 },
      grain: { amount: 0.25, size: 0.45, animated: true },
    },
  },
  {
    id: 'faded',
    label: 'Desbotado',
    hint: 'Foto lavada pelo sol.',
    values: { contrast: 0.8, saturate: 0.6, brightness: 1.1, sepia: 0.15 },
  },
  {
    id: 'old-film',
    label: 'Filme Antigo',
    hint: 'Cinema de época: sépia, granulação e vinheta.',
    values: {
      sepia: 0.75,
      contrast: 1.15,
      grain: { amount: 0.35, size: 0.6, animated: true },
      vignette: { amount: 0.6, color: '#1A0F05', size: 0.5, softness: 0.6 },
    },
  },
  {
    id: 'trance',
    label: 'Transe',
    hint: 'Alucinação, magia: cores trocadas.',
    values: { hueRotate: 150, saturate: 1.6, contrast: 1.1, blur: 0.3 },
  },
]);

const PRESET_BY_ID: ReadonlyMap<string, SlideFilterPreset> = new Map(SLIDE_FILTER_PRESETS.map((p) => [p.id, p]));

/** Preset pelo ID (`undefined` se não existe). */
export function slideFilterPreset(id: string): SlideFilterPreset | undefined {
  return PRESET_BY_ID.get(id);
}

/** Valores neutros (o filtro sem efeito). */
export const NEUTRAL_SLIDE_FILTER: Readonly<ResolvedSlideFilter> = Object.freeze({
  brightness: 1,
  contrast: 1,
  saturate: 1,
  sepia: 0,
  grayscale: 0,
  hueRotate: 0,
  invert: 0,
  blur: 0,
  tint: null,
  vignette: null,
  grain: null,
  scanlines: null,
  scope: 'stage',
  intensity: 1,
});

const lerp = (a: number, b: number, t: number): number => a + (b - a) * t;

/**
 * Filtro EFETIVO de um slide: neutro ← preset ← ajustes do próprio slide (campo a campo; as camadas `tint`/
 * `vignette`/`grain`/`scanlines` do slide SUBSTITUEM as do preset inteiras; `null` desliga a do preset). Depois
 * `intensity` (0..1) aproxima TUDO do neutro: 0 = sem filtro, 1 = pleno — o render usa para entrar/sair suave.
 * `null` = sem filtro (campo ausente, ou `intensity` 0).
 */
export function resolveSlideFilter(f: SlideFilter | undefined): ResolvedSlideFilter | null {
  if (!f) return null;
  const p = f.preset ? (PRESET_BY_ID.get(f.preset)?.values ?? {}) : {};
  const pick = <K extends keyof SlideFilterPresetValues>(k: K): SlideFilterPresetValues[K] =>
    f[k] !== undefined ? f[k] : p[k];
  const t = Math.max(0, Math.min(1, f.intensity ?? 1));
  if (t === 0) return null;
  const n = NEUTRAL_SLIDE_FILTER;
  const num = (k: 'brightness' | 'contrast' | 'saturate' | 'sepia' | 'grayscale' | 'hueRotate' | 'invert' | 'blur') =>
    lerp(n[k], (pick(k) as number | undefined) ?? n[k], t);
  const tint = pick('tint');
  const vignette = pick('vignette');
  const grain = pick('grain');
  const scan = pick('scanlines');
  return {
    brightness: num('brightness'),
    contrast: num('contrast'),
    saturate: num('saturate'),
    sepia: num('sepia'),
    grayscale: num('grayscale'),
    hueRotate: num('hueRotate'),
    invert: num('invert'),
    blur: num('blur'),
    tint: tint ? { color: tint.color, amount: tint.amount * t, blend: tint.blend ?? 'multiply' } : null,
    vignette: vignette
      ? {
          amount: vignette.amount * t,
          color: vignette.color ?? '#000000',
          size: vignette.size ?? 0.5,
          softness: vignette.softness ?? 0.6,
        }
      : null,
    grain: grain ? { amount: grain.amount * t, size: grain.size ?? 0.5, animated: grain.animated ?? false } : null,
    scanlines: scan ? { amount: scan.amount * t, spacing: scan.spacing ?? 3 } : null,
    scope: f.scope ?? 'stage',
    intensity: t,
  };
}
