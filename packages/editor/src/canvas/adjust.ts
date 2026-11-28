/**
 * Losango de AJUSTE (o amarelo do PowerPoint; puro): onde ficam as alças de ajuste de um preset
 * e que ajuste leva a alça até o mouse. As posições vêm do `ahLst` do ECMA-376
 * (`adjust.data.ts`), avaliadas com o MESMO motor de fórmulas da geometria (`evaluateGuides`) e os
 * mesmos padrões (`presetDefaults`) — o que o render desenha.
 *
 * Arrastar: o ajuste é o que põe a alça mais perto do mouse dentro dos limites do `ahLst`
 * (Gauss-Newton com diferenças finitas, depois de uma varredura grossa quando o limite é finito —
 * acha o ramo certo de ângulos e de fórmulas por partes). Tudo no referencial LOCAL do objeto
 * (caixa `0..w × 0..h`, antes do espelho), em unidades OOXML do preset.
 *
 * Contorno do Pedido 3 (`presetAdjustHandles` + inverso na `@vnbobo/geometry`): a interface fica;
 * a fonte dos dados troca quando ele chegar.
 */
import type { Geometry, Point } from '@vnbobo/format';
import { evaluateGuides, hasPreset, presetDefaults } from '@vnbobo/geometry';
import { PRESET_ADJUST_HANDLES, type AdjustHandleDef } from './adjust.data.ts';

export interface AdjustHandle {
  /** Posição no `ahLst` do preset. */
  index: number;
  /** Lugar da alça (caixa LOCAL, pt). */
  point: Point;
  def: AdjustHandleDef;
}

const NUMBER = /^-?\d+(\.\d+)?$/;

type Env = Readonly<Record<string, number>>;

function envOf(preset: string, w: number, h: number, adjust: Readonly<Record<string, number>>): Env | null {
  const def = PRESET_ADJUST_HANDLES[preset];
  if (!def || !hasPreset(preset)) return null;
  try {
    return evaluateGuides(
      def.gd.map(([name, fmla]) => ({ name, fmla })),
      { ...presetDefaults(preset), ...adjust, w, h },
    );
  } catch {
    return null;
  }
}

const value = (env: Env, s: string): number =>
  s === '' ? Number.NaN : NUMBER.test(s) ? Number(s) : (env[s] ?? Number.NaN);

function presetOf(g: Geometry | undefined): { preset: string; adjust: Readonly<Record<string, number>> } | null {
  return g && 'preset' in g ? { preset: g.preset, adjust: g.adjust ?? {} } : null;
}

/** Alças de ajuste de uma geometria numa caixa `w × h` (vazio: sem preset ou sem ajuste). */
export function adjustHandles(geometry: Geometry | undefined, w: number, h: number): AdjustHandle[] {
  const p = presetOf(geometry);
  const def = p ? PRESET_ADJUST_HANDLES[p.preset] : undefined;
  const env = p && def ? envOf(p.preset, w, h, p.adjust) : null;
  if (!def || !env) return [];
  const out: AdjustHandle[] = [];
  def.ah.forEach((d, index) => {
    const point = { x: value(env, d[7]), y: value(env, d[8]) };
    if (Number.isFinite(point.x) && Number.isFinite(point.y)) out.push({ index, point, def: d });
  });
  return out;
}

interface Variable {
  name: string;
  min: string;
  max: string;
}

/** Varredura grossa só quando o intervalo é finito e não absurdo (ângulos, frações). */
const SCAN_STEPS = 48;
const UNBOUNDED = 1e9;

/**
 * Ajustes que levam a alça `index` até `target` (caixa LOCAL), dentro dos limites do `ahLst`;
 * devolve SÓ os ajustes desta alça (inteiros, como o PowerPoint grava). `{}` se não houver alça.
 */
export function solveAdjust(
  geometry: Geometry | undefined,
  w: number,
  h: number,
  index: number,
  target: Point,
): Record<string, number> {
  const p = presetOf(geometry);
  const d = p ? PRESET_ADJUST_HANDLES[p.preset]?.ah[index] : undefined;
  if (!p || !d) return {};
  const vars: Variable[] = [];
  if (d[1]) vars.push({ name: d[1], min: d[2], max: d[3] });
  if (d[4]) vars.push({ name: d[4], min: d[5], max: d[6] });
  if (!vars.length) return {};
  const base: Record<string, number> = { ...presetDefaults(p.preset), ...p.adjust };
  const withVals = (vs: readonly number[]): Record<string, number> => {
    const adj = { ...base };
    vars.forEach((v, i) => (adj[v.name] = vs[i] as number));
    return adj;
  };
  const posAt = (vs: readonly number[]): Point | null => {
    const env = envOf(p.preset, w, h, withVals(vs));
    if (!env) return null;
    const q = { x: value(env, d[7]), y: value(env, d[8]) };
    return Number.isFinite(q.x) && Number.isFinite(q.y) ? q : null;
  };
  const bounds = (vs: readonly number[]): [number, number][] => {
    const env = envOf(p.preset, w, h, withVals(vs));
    return vars.map((v) => {
      const lo = env ? value(env, v.min) : Number.NaN;
      const hi = env ? value(env, v.max) : Number.NaN;
      return [Number.isFinite(lo) ? lo : -Infinity, Number.isFinite(hi) ? hi : Infinity];
    });
  };
  const clamp = (vs: number[]): number[] => {
    const b = bounds(vs);
    return vs.map((v, i) => Math.min(b[i]![1], Math.max(b[i]![0], v)));
  };
  const err = (vs: readonly number[]): number => {
    const q = posAt(vs);
    return q ? Math.hypot(q.x - target.x, q.y - target.y) : Infinity;
  };
  let vals = clamp(vars.map((v) => base[v.name] ?? 0));
  // varredura grossa por variável (ramo certo de ângulos e fórmulas por partes)
  for (let i = 0; i < vals.length; i++) {
    const [lo, hi] = bounds(vals)[i]!;
    if (!Number.isFinite(lo) || !Number.isFinite(hi) || hi - lo > UNBOUNDED) continue;
    let best = vals[i]!;
    let bestErr = err(vals);
    for (let k = 0; k <= SCAN_STEPS; k++) {
      const trial = [...vals];
      trial[i] = lo + ((hi - lo) * k) / SCAN_STEPS;
      const e = err(trial);
      if (e < bestErr) {
        bestErr = e;
        best = trial[i]!;
      }
    }
    vals[i] = best;
  }
  // Gauss-Newton com diferenças finitas (Levenberg leve), limitado a cada passo
  for (let iter = 0; iter < 16; iter++) {
    const q = posAt(vals);
    if (!q) break;
    const r = [q.x - target.x, q.y - target.y] as const;
    if (Math.hypot(r[0], r[1]) < 1e-6) break;
    const J: [number, number][] = vals.map((v, i) => {
      const step = Math.max(1, Math.abs(v) * 1e-6);
      const trial = [...vals];
      trial[i] = v + step;
      const q2 = posAt(trial) ?? q;
      return [(q2.x - q.x) / step, (q2.y - q.y) / step];
    });
    let next: number[];
    if (J.length === 1) {
      const [jx, jy] = J[0]!;
      const n = jx * jx + jy * jy;
      if (n < 1e-18) break;
      next = [vals[0]! - (jx * r[0] + jy * r[1]) / n];
    } else {
      const [a, b] = J as [[number, number], [number, number]];
      // JᵀJ (2×2) e Jᵀr
      const m00 = a[0] * a[0] + a[1] * a[1];
      const m01 = a[0] * b[0] + a[1] * b[1];
      const m11 = b[0] * b[0] + b[1] * b[1];
      const g0 = a[0] * r[0] + a[1] * r[1];
      const g1 = b[0] * r[0] + b[1] * r[1];
      const lambda = 1e-9 * (m00 + m11);
      const det = (m00 + lambda) * (m11 + lambda) - m01 * m01;
      if (Math.abs(det) < 1e-18) break;
      next = [vals[0]! - ((m11 + lambda) * g0 - m01 * g1) / det, vals[1]! - ((m00 + lambda) * g1 - m01 * g0) / det];
    }
    const clamped = clamp(next);
    if (err(clamped) >= err(vals) - 1e-9) {
      // passo que não melhora: meio passo (busca linear simples)
      const half = clamp(vals.map((v, i) => (v + (clamped[i] as number)) / 2));
      if (err(half) >= err(vals) - 1e-9) break;
      vals = half;
    } else vals = clamped;
  }
  return Object.fromEntries(vars.map((v, i) => [v.name, Math.round(vals[i] as number)]));
}
