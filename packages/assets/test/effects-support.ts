/**
 * Apoio dos testes dos Efeitos Artísticos (arquiteto, 27/10/2026): imagens SINTÉTICAS (geradas por código; nada de
 * conteúdo dos jogos) e o CONTRATO que todo efeito cumpre (docs/EFEITOS_ARTISTICOS.md §1.3 e §6). Cada família chama
 * `describeEffectContract('<família>')` no seu teste e acrescenta os testes do VISUAL dos seus efeitos.
 */
import { describe, expect, it } from 'vitest';
import {
  ARTISTIC_RUNTIME,
  applyArtistic,
  effectsOfFamily,
  type ArtisticEffectDef,
  type ArtisticFamily,
  type ArtisticOp,
} from '../src/effects/index.ts';

export type SynthKind = 'scene' | 'sprite' | 'gradient' | 'checker' | 'flat' | 'empty';

/**
 * Imagem RGBA sintética `w × h`:
 * - `scene` — céu em degradê, "sol" claro, chão escuro, faixas coloridas e bordas nítidas (opaca);
 * - `sprite` — "personagem" (elipse + cabeça) colorido e opaco num fundo TOTALMENTE transparente, borda antisserrilhada;
 * - `gradient` — degradê horizontal de cinza; `checker` — xadrez preto e branco de 8 px; `flat` — cor única;
 * - `empty` — tudo transparente.
 */
export function synth(kind: SynthKind, w: number, h: number): Uint8Array {
  const out = new Uint8Array(w * h * 4);
  const s = Math.min(w, h);
  for (let y = 0; y < h; y++)
    for (let x = 0; x < w; x++) {
      const p = (y * w + x) * 4;
      const u = (x + 0.5) / w;
      const v = (y + 0.5) / h;
      let r = 0;
      let g = 0;
      let b = 0;
      let a = 255;
      switch (kind) {
        case 'scene': {
          if (v < 0.6) {
            r = 60 + 120 * v;
            g = 110 + 120 * v;
            b = 230 - 40 * v;
          } else {
            r = 70 - 40 * (v - 0.6);
            g = 90 - 50 * (v - 0.6);
            b = 40;
          }
          const dx = (x - w * 0.7) / s;
          const dy = (y - h * 0.25) / s;
          if (dx * dx + dy * dy < 0.012) [r, g, b] = [255, 236, 170];
          if (u > 0.1 && u < 0.35 && v > 0.45 && v < 0.85) {
            const band = Math.floor(u * 40) % 3;
            [r, g, b] = band === 0 ? [220, 40, 40] : band === 1 ? [40, 180, 70] : [250, 250, 250];
          }
          break;
        }
        case 'sprite': {
          const bx = (x + 0.5 - w / 2) / (w * 0.22);
          const by = (y + 0.5 - h * 0.62) / (h * 0.32);
          const hx = (x + 0.5 - w / 2) / (s * 0.13);
          const hy = (y + 0.5 - h * 0.24) / (s * 0.13);
          const body = 1 - Math.hypot(bx, by);
          const head = 1 - Math.hypot(hx, hy);
          const cover = Math.max(0, Math.min(1, Math.max(body * w * 0.22, head * s * 0.13) + 0.5));
          a = Math.round(cover * 255);
          if (head > body) [r, g, b] = [250, 210, 180];
          else [r, g, b] = [200 * u + 30, 60, 220 - 150 * v];
          break;
        }
        case 'gradient':
          r = g = b = Math.round(255 * u);
          break;
        case 'checker':
          r = g = b = (Math.floor(x / 8) + Math.floor(y / 8)) % 2 ? 255 : 0;
          break;
        case 'flat':
          [r, g, b] = [180, 90, 40];
          break;
        case 'empty':
          a = 0;
          break;
      }
      out[p] = Math.round(r);
      out[p + 1] = Math.round(g);
      out[p + 2] = Math.round(b);
      out[p + 3] = a;
    }
  return out;
}

/** Média por canal (0..255) ponderada pelo alfa: [r, g, b, alfa]. */
export function meanRgba(px: Uint8Array): [number, number, number, number] {
  let r = 0;
  let g = 0;
  let b = 0;
  let a = 0;
  for (let p = 0; p < px.length; p += 4) {
    const al = px[p + 3] as number;
    r += (px[p] as number) * al;
    g += (px[p + 1] as number) * al;
    b += (px[p + 2] as number) * al;
    a += al;
  }
  const n = px.length / 4;
  return a > 0 ? [r / a, g / a, b / a, a / n] : [0, 0, 0, 0];
}

/** Diferença absoluta média por byte (0..255). */
export function meanAbsDiff(a: Uint8Array, b: Uint8Array): number {
  let s = 0;
  for (let i = 0; i < a.length; i++) s += Math.abs((a[i] as number) - (b[i] as number));
  return s / a.length;
}

export const op = (def: ArtisticEffectDef, extra: Partial<ArtisticOp> = {}): ArtisticOp => ({
  op: 'artistic',
  effect: def.id,
  ...extra,
});

/** Extremos dos parâmetros numéricos (todos no mínimo; todos no máximo). */
export function paramExtremes(def: ArtisticEffectDef): Record<string, number>[] {
  const lo: Record<string, number> = {};
  const hi: Record<string, number> = {};
  for (const p of def.params)
    if (p.kind === 'number') {
      lo[p.key] = p.min;
      hi[p.key] = p.max;
    }
  return [lo, hi];
}

/** Tamanho do teste de orçamento (px). `EFX_BENCH=1` mede numa imagem de 4 MP (2400 × 1667). */
const BENCH = typeof process !== 'undefined' && process.env['EFX_BENCH'] === '1';
const BUDGET_W = BENCH ? 2400 : 640;
const BUDGET_H = BENCH ? 1667 : 400;
/** Folga do orçamento sob a carga do portão (outras suítes rodando juntas; no portão global com 4 processos um efeito leve chegou a 3,4× o medido livre — 28/10). O orçamento REAL é o do `EFX_BENCH=1` e o do catálogo medido (docs/EFEITOS_ARTISTICOS.md §1.4). */
const BUDGET_SLACK = BENCH ? 1 : 5;
/** Medições do orçamento: 1 aquecimento (JIT) + o MÍNIMO de N execuções (fechamento, 28/10: um disparo frio oscilava 2–5× sob carga). */
const BUDGET_RUNS = 3;
/** Tempo-limite dos testes que rodam o efeito várias vezes (o padrão de 5 s do vitest estoura sob carga). */
const SLOW_TIMEOUT_MS = 60_000;

/** O menor tempo (ms) de `runs` execuções de `fn`, depois de 1 aquecimento. */
export function minRunMs(fn: () => void, runs = BUDGET_RUNS): number {
  fn();
  let best = Infinity;
  for (let i = 0; i < runs; i++) {
    const t0 = performance.now();
    fn();
    best = Math.min(best, performance.now() - t0);
  }
  return best;
}

/**
 * O CONTRATO de todos os efeitos da família (docs/EFEITOS_ARTISTICOS.md §6): mistura 0 = identidade exata; tamanho
 * e determinismo; imagem vazia continua vazia; transparente continua transparente (`preserve`); extremos dos
 * parâmetros; semente; independência de resolução; orçamento de tempo.
 */
export function describeEffectContract(family: ArtisticFamily): void {
  const defs = effectsOfFamily(family);
  describe(`contrato dos efeitos — ${family}`, () => {
    it('a família tem efeitos e todos com metadados pt-BR', () => {
      expect(defs.length).toBeGreaterThanOrEqual(11);
      for (const d of defs) {
        expect(d.label.length, d.id).toBeGreaterThan(0);
        expect(d.look.length, d.id).toBeGreaterThan(0);
      }
    });

    for (const def of defs) {
      describe(def.id, () => {
        const scene = synth('scene', 96, 64);
        const sprite = synth('sprite', 80, 96);

        it(
          'amount 0 = cópia EXATA; tamanho certo; determinístico; a entrada não muda',
          () => {
            const before = scene.slice();
            expect(applyArtistic(scene, 96, 64, op(def, { amount: 0 }))).toEqual(scene);
            const a = applyArtistic(scene, 96, 64, op(def, { seed: 3 }));
            const b = applyArtistic(scene, 96, 64, op(def, { seed: 3 }));
            expect(a.length).toBe(scene.length);
            expect(a).toEqual(b);
            expect(scene).toEqual(before);
          },
          SLOW_TIMEOUT_MS,
        );

        it('imagem toda transparente continua toda transparente', () => {
          const out = applyArtistic(synth('empty', 40, 30), 40, 30, op(def));
          for (let i = 3; i < out.length; i += 4) if (out[i] !== 0) throw new Error(`alfa ${out[i]} no byte ${i}`);
        });

        if (def.alpha === 'preserve')
          it('alfa preservado: pixel transparente continua transparente e o alfa não muda', () => {
            const out = applyArtistic(sprite, 80, 96, op(def));
            for (let i = 3; i < out.length; i += 4) expect(out[i]).toBe(sprite[i]);
          });

        it('extremos dos parâmetros não quebram nem fogem do tamanho', () => {
          for (const params of paramExtremes(def)) {
            const out = applyArtistic(scene, 96, 64, op(def, { params }));
            expect(out.length).toBe(scene.length);
          }
        });

        if (!def.pending) {
          it(def.seeded ? 'a semente muda o resultado' : 'sem semente: a semente não muda nada', () => {
            const a = applyArtistic(scene, 96, 64, op(def, { seed: 1 }));
            const b = applyArtistic(scene, 96, 64, op(def, { seed: 2 }));
            if (def.seeded) expect(a).not.toEqual(b);
            else expect(a).toEqual(b);
          });

          it('o efeito pleno muda a imagem', () => {
            expect(meanAbsDiff(applyArtistic(scene, 96, 64, op(def)), scene)).toBeGreaterThan(1);
          });

          it(
            'independente da resolução: o dobro do tamanho dá a mesma aparência média',
            () => {
              const small = applyArtistic(synth('scene', 120, 80), 120, 80, op(def));
              const big = applyArtistic(synth('scene', 240, 160), 240, 160, op(def));
              const ms = meanRgba(small);
              const mb = meanRgba(big);
              for (let c = 0; c < 4; c++)
                expect(Math.abs((ms[c] as number) - (mb[c] as number)), `canal ${c}`).toBeLessThan(20);
            },
            SLOW_TIMEOUT_MS,
          );

          it(
            `orçamento ${def.cost}: ≤ ${ARTISTIC_RUNTIME.budgetMsPerMp[def.cost]} ms/MP`,
            () => {
              const img = synth('scene', BUDGET_W, BUDGET_H);
              const ms = minRunMs(() => applyArtistic(img, BUDGET_W, BUDGET_H, op(def)));
              const mp = (BUDGET_W * BUDGET_H) / 1e6;
              expect(ms / mp).toBeLessThan(ARTISTIC_RUNTIME.budgetMsPerMp[def.cost] * BUDGET_SLACK);
              if (BENCH) expect(ms).toBeLessThan(ARTISTIC_RUNTIME.maxMsAt4Mp);
            },
            SLOW_TIMEOUT_MS,
          );
        }
      });
    }
  });
}
