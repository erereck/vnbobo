/**
 * **Cor Transparente com tolerância** (M1): os pixels a até `tolerance` (ΔE76) da cor escolhida ficam transparentes,
 * com uma rampa suave de `softness` ΔE (sem serrilhado na borda). PURO.
 *
 * O "Definir Cor Transparente" de hoje (`ColorOp` `clrChange`) é EXATO (tolerância fixa por formato, como o
 * PowerPoint) — o formato não tem o campo de tolerância (pedido ao formato, PLANO_F7 §7). Contorno desta ferramenta:
 * o resultado vira uma IMAGEM NOVA (PNG com alfa), como o Remover Plano de Fundo.
 *
 * `contiguous`: só a região LIGADA ao ponto clicado (como a "varinha mágica"); sem ele, a cor some da imagem toda
 * (como o PowerPoint). A cor dos pixels da rampa é descontaminada (sem o halo da cor tirada).
 */
import { L_WEIGHT, labImage } from './lab.ts';

export interface TransparentColorOptions {
  /** Cor a tirar (sRGB 8 bits). */
  color: readonly [number, number, number];
  /** Até onde a cor some por inteiro (ΔE76). Padrão 10. */
  tolerance?: number;
  /** Largura da rampa depois da tolerância (ΔE76). Padrão 4. */
  softness?: number;
  /** Só a região ligada a este pixel (vizinhança 4); `null` = a imagem toda. */
  contiguous?: { x: number; y: number } | null;
}

export interface TransparentColorResult {
  readonly rgba: Uint8ClampedArray;
  /** Pixels que ficaram (meio) transparentes por causa da cor. */
  readonly changed: number;
}

export const TRANSPARENT_DEFAULTS = Object.freeze({ tolerance: 10, softness: 4 });

/** Cor (sRGB) do pixel `(x, y)` — o conta-gotas da janela. */
export function pickColor(
  rgba: Uint8Array | Uint8ClampedArray,
  w: number,
  x: number,
  y: number,
): [number, number, number] {
  const i = (Math.floor(y) * w + Math.floor(x)) * 4;
  return [rgba[i] as number, rgba[i + 1] as number, rgba[i + 2] as number];
}

export function transparentColor(
  rgba: Uint8Array | Uint8ClampedArray,
  w: number,
  h: number,
  opts: TransparentColorOptions,
  out: Uint8ClampedArray = new Uint8ClampedArray(w * h * 4),
  lab: Uint8Array = labImage(rgba, w * h),
): TransparentColorResult {
  const n = w * h;
  const tol = Math.max(0, opts.tolerance ?? TRANSPARENT_DEFAULTS.tolerance);
  const soft = Math.max(0.01, opts.softness ?? TRANSPARENT_DEFAULTS.softness);
  const [tr, tg, tb] = opts.color;
  // a cor escolhida no MESMO Lab quantizado dos pixels: a própria cor fica a distância 0 (tolerância 0 = exata)
  const target = labImage(new Uint8Array([tr, tg, tb, 255]), 1);
  const t0 = target[0] as number;
  const t1 = target[1] as number;
  const t2 = target[2] as number;
  const far2 = (tol + soft) * (tol + soft);
  out.set(rgba);
  /** Fator de opacidade (0 = some, 1 = fica) pela distância à cor. */
  const factor = (p: number): number => {
    const o = p * 3;
    const dl = (lab[o] as number) - t0;
    const da = (lab[o + 1] as number) - t1;
    const db = (lab[o + 2] as number) - t2;
    const d2 = L_WEIGHT * dl * dl + da * da + db * db;
    if (d2 >= far2) return 1;
    const d = Math.sqrt(d2);
    return d <= tol ? 0 : (d - tol) / soft;
  };
  let changed = 0;
  const apply = (p: number, f: number): void => {
    const i = p * 4;
    const a = rgba[i + 3] as number;
    if (!a) return;
    out[i + 3] = Math.round(a * f);
    changed++;
    if (f > 0) {
      // descontamina: C = f·X + (1 − f)·cor → X
      const k = 1 - f;
      out[i] = clamp255(((rgba[i] as number) - k * tr) / f);
      out[i + 1] = clamp255(((rgba[i + 1] as number) - k * tg) / f);
      out[i + 2] = clamp255(((rgba[i + 2] as number) - k * tb) / f);
    }
  };
  if (!opts.contiguous) {
    for (let p = 0; p < n; p++) {
      const f = factor(p);
      if (f < 1) apply(p, f);
    }
    return { rgba: out, changed };
  }
  const sx = Math.max(0, Math.min(w - 1, Math.floor(opts.contiguous.x)));
  const sy = Math.max(0, Math.min(h - 1, Math.floor(opts.contiguous.y)));
  const seen = new Uint8Array(n);
  const queue = new Int32Array(n);
  let head = 0;
  let tail = 0;
  const start = sy * w + sx;
  if (factor(start) < 1) {
    queue[tail++] = start;
    seen[start] = 1;
  }
  while (head < tail) {
    const p = queue[head++] as number;
    const f = factor(p);
    apply(p, f);
    // a região segue só pelo miolo (a rampa é a borda dela)
    if (f > 0) continue;
    const x = p % w;
    for (const q of [x > 0 ? p - 1 : -1, x < w - 1 ? p + 1 : -1, p >= w ? p - w : -1, p < n - w ? p + w : -1]) {
      if (q < 0 || seen[q]) continue;
      seen[q] = 1;
      if (factor(q) < 1) queue[tail++] = q;
    }
  }
  return { rgba: out, changed };
}

function clamp255(v: number): number {
  return v <= 0 ? 0 : v >= 255 ? 255 : Math.round(v);
}
