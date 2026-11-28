/**
 * **Remover Plano de Fundo** (M1) de ponta a ponta sobre pixels RGBA: sugestão (`segment.ts`) + marcas
 * (`marks.ts`) + borda suave (`matte.ts`). PURO: o Worker (`image-tools.worker.ts`) e os testes usam o mesmo.
 *
 * Uma SESSÃO por imagem: o Lab é calculado uma vez; cada nova tentativa (tolerância, marca nova, "Excluir marca")
 * só refaz a inundação e a borda.
 */
import { rasterizeStrokes, type Stroke } from './marks.ts';
import { applyMatte, type MatteOptions } from './matte.ts';
import { createSegmenter, SEGMENT_DEFAULTS, type SegmentOptions, type SegmentStats } from './segment.ts';

export interface RemoveBgOptions extends Omit<SegmentOptions, 'marks'>, MatteOptions {
  /** Traços "manter"/"remover" (o mais novo vence). */
  strokes?: readonly Stroke[];
}

export interface RemoveBgResult {
  /** RGBA com o alfa novo (a cor descontaminada na borda). Reaproveitado entre tentativas da mesma sessão. */
  readonly rgba: Uint8ClampedArray;
  /** Máscara binária (1 = fica). */
  readonly mask: Uint8Array;
  /** Fração dos pixels que saíram (0..1). */
  readonly removed: number;
  readonly stats: SegmentStats & { readonly band: number; readonly projected: number };
  readonly ms: Readonly<Record<string, number>>;
}

export interface RemoveBgSession {
  readonly w: number;
  readonly h: number;
  run(opts?: RemoveBgOptions): RemoveBgResult;
}

const now = (): number => (typeof performance !== 'undefined' ? performance.now() : Date.now());

export function createRemoveBgSession(rgba: Uint8Array | Uint8ClampedArray, w: number, h: number): RemoveBgSession {
  const seg = createSegmenter(rgba, w, h);
  let out: Uint8ClampedArray | null = null;
  const bandScratch = new Uint8Array(w * h);
  return {
    w,
    h,
    run(opts = {}) {
      const t0 = now();
      const marks = rasterizeStrokes(opts.strokes ?? [], w, h);
      const tMarks = now() - t0;
      let { mask, stats } = seg.segment({ ...opts, marks });
      // tolerância automática que levou QUASE TUDO (≥ 98 %): o objeto era da cor do fundo com o ruído medido — tenta
      // de novo mais estrito (até o mínimo), antes de mostrar uma imagem vazia
      const auto = opts.tolerance === undefined || opts.tolerance === 'auto';
      while (auto && stats.background >= 0.98 * w * h && stats.tolerance > SEGMENT_DEFAULTS.autoMin) {
        const tolerance = Math.max(SEGMENT_DEFAULTS.autoMin, Math.round(stats.tolerance * 0.6));
        ({ mask, stats } = seg.segment({ ...opts, marks, tolerance }));
      }
      const t1 = now();
      out ??= new Uint8ClampedArray(w * h * 4);
      const matte = applyMatte(rgba, w, h, mask, out, opts, bandScratch);
      const tMatte = now() - t1;
      const ms = { marks: tMarks, ...stats.ms, matte: tMatte, total: now() - t0 };
      return {
        rgba: out,
        mask,
        removed: stats.background / Math.max(1, w * h),
        stats: { ...stats, ...matte },
        ms,
      };
    },
  };
}
