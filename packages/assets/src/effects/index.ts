/**
 * `@vnbobo/assets/effects` — REGISTRO e DESPACHO dos Efeitos Artísticos (arquiteto, 27/10/2026 —
 * docs/EFEITOS_ARTISTICOS.md §4). Puro (sem Node/DOM): o build (`applyColorOps` → `variant.ts`) e o editor (Web
 * Worker/canvas) chamam a MESMA função — fidelidade exata entre o palco do editor e o jogo publicado.
 *
 * - `ARTISTIC_EFFECTS` / `artisticEffect(id)`: metadados pt-BR, categoria, parâmetros e o kernel de cada efeito;
 * - `resolveArtisticParams`: padrões + grampo + arredondamento dos inteiros (o que o kernel recebe);
 * - `applyArtistic(rgba, w, h, op)`: roda o kernel (no TAMANHO DE TRABALHO para os caros), cuida do alfa conforme
 *   `alpha` e mistura com a entrada por `amount` (0 = cópia exata).
 */
import { ARTISTIC_EFFECT_IDS, type ArtisticEffectId, type ArtisticParams, type ColorOp } from '@vnbobo/format';
import { ART_EFFECTS } from './art.ts';
import { CINEMA_EFFECTS } from './cinema.ts';
import { clamp, copyAlpha, mixImages, resizeRgba } from './kit.ts';
import { PP_PAINT_EFFECTS } from './pp-paint.ts';
import { PP_SKETCH_EFFECTS } from './pp-sketch.ts';
import { RETRO_EFFECTS } from './retro.ts';
import type { ArtisticEffectDef, ArtisticFamily, EffectContext, ParamSpec, ResolvedParams } from './types.ts';

export * from './types.ts';

export type ArtisticOp = Extract<ColorOp, { op: 'artistic' }>;

/** Limites de execução (constantes em config — regra do Erick). */
export const ARTISTIC_RUNTIME = Object.freeze({
  /**
   * TAMANHO DE TRABALHO por custo (px): acima disto o efeito roda numa cópia reduzida (média de área) e volta ao
   * tamanho original (bilinear) antes da mistura — os parâmetros são relativos ao menor lado, então o visual é o
   * mesmo. `light` roda sempre no tamanho cheio; `heavy` a 2 MP cumpre "≤ 3 s numa imagem de 4 MP" a 1,5 s/MP.
   */
  workMaxPixels: { light: Infinity, medium: 4_000_000, heavy: 2_000_000 } as const,
  /** Orçamento por megapixel no Node (ms) por custo — o teste de contrato confere com folga. */
  budgetMsPerMp: { light: 120, medium: 350, heavy: 1500 } as const,
  /** Teto absoluto numa imagem de 4 MP (ms). */
  maxMsAt4Mp: 3000,
});

/** Todos os efeitos, na ordem de `ARTISTIC_EFFECT_IDS` (a da galeria). */
const ALL: readonly ArtisticEffectDef[] = [
  ...PP_SKETCH_EFFECTS,
  ...PP_PAINT_EFFECTS,
  ...CINEMA_EFFECTS,
  ...RETRO_EFFECTS,
  ...ART_EFFECTS,
];

const BY_ID: ReadonlyMap<string, ArtisticEffectDef> = new Map(ALL.map((d) => [d.id, d]));

export const ARTISTIC_EFFECTS: readonly ArtisticEffectDef[] = Object.freeze(
  ARTISTIC_EFFECT_IDS.map((id) => {
    const d = BY_ID.get(id);
    if (!d) throw new Error(`efeito artístico sem kernel no registro: ${id}`);
    return d;
  }),
);
if (ALL.length !== ARTISTIC_EFFECT_IDS.length)
  throw new Error(`registro de efeitos com ${ALL.length} entradas; o formato lista ${ARTISTIC_EFFECT_IDS.length}`);

/** Definição de um efeito (`undefined` se o ID não existe). */
export function artisticEffect(id: string): ArtisticEffectDef | undefined {
  return BY_ID.get(id);
}

/** Efeitos de uma família (ordem da galeria). */
export function effectsOfFamily(family: ArtisticFamily): readonly ArtisticEffectDef[] {
  return ARTISTIC_EFFECTS.filter((d) => d.family === family);
}

const COLOR_RE = /^#[0-9A-Fa-f]{6}([0-9A-Fa-f]{2})?$/;

function resolveOne(spec: ParamSpec, raw: unknown): number | boolean | string {
  switch (spec.kind) {
    case 'number': {
      if (typeof raw !== 'number' || !Number.isFinite(raw)) return spec.default;
      const v = clamp(raw, spec.min, spec.max);
      return spec.unit === 'count' ? Math.round(v) : v;
    }
    case 'boolean':
      return typeof raw === 'boolean' ? raw : spec.default;
    case 'color':
      return typeof raw === 'string' && COLOR_RE.test(raw) ? raw.toUpperCase() : spec.default;
    case 'choice':
      return typeof raw === 'string' && spec.choices.some((c) => c.value === raw) ? raw : spec.default;
  }
}

/**
 * Parâmetros que o kernel recebe: TODAS as chaves da especificação, com o padrão onde falta ou o valor é do tipo
 * errado, números grampeados na faixa, `count` arredondado. Chaves desconhecidas são ignoradas.
 */
export function resolveArtisticParams(def: ArtisticEffectDef, params: ArtisticParams | undefined): ResolvedParams {
  const out: Record<string, number | boolean | string> = {};
  for (const spec of def.params) out[spec.key] = resolveOne(spec, params?.[spec.key]);
  return Object.freeze(out);
}

function makeContext(params: ResolvedParams, seed: number, w: number, h: number): EffectContext {
  return {
    params,
    seed,
    minSide: Math.min(w, h),
    num: (k) => {
      const v = params[k];
      return typeof v === 'number' ? v : 0;
    },
    bool: (k) => params[k] === true,
    str: (k) => {
      const v = params[k];
      return typeof v === 'string' ? v : '';
    },
  };
}

/**
 * Aplica UM efeito artístico a pixels RGBA (alfa reto, `w × h`). Devolve imagem NOVA; a entrada não muda.
 * `amount` 0 = cópia exata da entrada. ID desconhecido lança (o validador do formato já recusa antes).
 */
export function applyArtistic(rgba: Uint8Array, w: number, h: number, op: ArtisticOp): Uint8Array {
  if (rgba.length !== w * h * 4)
    throw new Error(`efeito artístico: esperado ${w}×${h} RGBA, veio ${rgba.length} bytes`);
  const def = BY_ID.get(op.effect);
  if (!def) throw new Error(`efeito artístico desconhecido: ${op.effect}`);
  const amount = clamp(op.amount ?? 1, 0, 1);
  if (amount === 0 || w === 0 || h === 0) return rgba.slice();
  const seed = Math.max(0, Math.floor(op.seed ?? 0));
  const params = resolveArtisticParams(def, op.params);
  let out: Uint8Array;
  const px = w * h;
  const work = ARTISTIC_RUNTIME.workMaxPixels[def.cost];
  if (px > work) {
    const k = Math.sqrt(work / px);
    const ww = Math.max(1, Math.round(w * k));
    const wh = Math.max(1, Math.round(h * k));
    const small = resizeRgba(rgba, w, h, ww, wh);
    const done = def.apply(small, ww, wh, makeContext(params, seed, ww, wh));
    out = resizeRgba(done, ww, wh, w, h);
  } else {
    out = def.apply(rgba, w, h, makeContext(params, seed, w, h));
  }
  if (out.length !== rgba.length) throw new Error(`efeito ${def.id}: o kernel devolveu tamanho errado`);
  if (def.alpha === 'preserve') copyAlpha(rgba, out);
  return amount >= 1 ? out : mixImages(rgba, out, amount);
}

/**
 * Aplica um efeito numa TIRA de `frames` quadros empilhados (GIF animado → `w × (h·frames)`): cada quadro é
 * processado sozinho (nada vaza entre quadros) com a semente `seed + índice` (o grão muda de quadro a quadro).
 */
export function applyArtisticFrames(
  strip: Uint8Array,
  w: number,
  frameH: number,
  frames: number,
  op: ArtisticOp,
): Uint8Array {
  if (frames <= 1) return applyArtistic(strip, w, frameH, op);
  const bytes = w * frameH * 4;
  const out = new Uint8Array(strip.length);
  for (let f = 0; f < frames; f++) {
    const frame = strip.subarray(f * bytes, (f + 1) * bytes);
    out.set(applyArtistic(frame, w, frameH, { ...op, seed: (op.seed ?? 0) + f }), f * bytes);
  }
  return out;
}

/**
 * Etiqueta das VERSÕES dos kernels usados por `ops` (`"blur@1,pixel-art@p"`; `p` = pendente) — o cache do build
 * (`variant.ts`) e o do editor incluem na chave: kernel mudou (`version` subiu) = variante refeita. `''` sem
 * efeito artístico (a chave de antes fica igual).
 */
export function artisticKernelTag(ops: readonly ColorOp[]): string {
  const tags: string[] = [];
  for (const op of ops)
    if (op.op === 'artistic') {
      const d = BY_ID.get(op.effect);
      tags.push(`${op.effect}@${d?.pending ? 'p' : (d?.version ?? 1)}`);
    }
  return tags.join(',');
}

/** IDs ainda sem kernel (esqueleto) — o relatório do registro e o editor (selo "em breve") usam. */
export function pendingArtisticEffects(): ArtisticEffectId[] {
  return ARTISTIC_EFFECTS.filter((d) => d.pending).map((d) => d.id);
}
