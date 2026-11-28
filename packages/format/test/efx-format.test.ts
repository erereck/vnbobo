/**
 * Efeitos Artísticos e Filtro do Slide (arquiteto, 27/10/2026 — docs/EFEITOS_ARTISTICOS.md §2). Tudo ADITIVO e
 * OPCIONAL: projetos de antes iguais; o validador recusa efeito/preset desconhecido; a chave da variante inclui a op
 * nova. Dados SINTÉTICOS.
 */
import { describe, expect, it } from 'vitest';
import {
  ARTISTIC_EFFECT_IDS,
  ARTISTIC_LIMITS,
  NEUTRAL_SLIDE_FILTER,
  SLIDE_FILTER_PRESETS,
  SLIDE_FILTER_PRESET_IDS,
  imageVariantKey,
  isArtisticEffectId,
  resolveSlideFilter,
  slideFilterPreset,
  validateSectionFile,
  validateSlide,
  type ArtisticEffectId,
  type ColorOp,
  type SectionFile,
  type Slide,
  type SlideFilterPresetId,
} from '../src/index.ts';
import { loadMinimal } from './fixture.ts';

function section(): SectionFile {
  return loadMinimal().section as SectionFile;
}

/** O 1º slide do mínimo tem uma imagem (`demo.s256/2`). */
function withImageOps(ops: unknown): unknown {
  const s = section();
  const slide = s.slides[0] as Slide;
  const img = slide.objects.find((o) => o.kind === 'image') as { image: { colorOps?: unknown } };
  img.image.colorOps = ops;
  return slide;
}

function withFilter(filter: unknown): unknown {
  const slide = section().slides[0] as unknown as Record<string, unknown>;
  slide['filter'] = filter;
  return slide;
}

const errorsOf = (r: ReturnType<typeof validateSlide>): string[] =>
  r.ok ? [] : r.errors.map((e) => `${e.path}: ${e.message}`);

describe('catálogo de IDs', () => {
  it('64 efeitos: 22 do PowerPoint + 42 novos, únicos, kebab-case ASCII', () => {
    expect(ARTISTIC_EFFECT_IDS.length).toBe(64);
    expect(new Set(ARTISTIC_EFFECT_IDS).size).toBe(ARTISTIC_EFFECT_IDS.length);
    for (const id of ARTISTIC_EFFECT_IDS) expect(id).toMatch(/^[a-z0-9]+(-[a-z0-9]+)*$/);
    expect(ARTISTIC_EFFECT_IDS.slice(0, 22)).toContain('glow-edges');
    expect(isArtisticEffectId('marker')).toBe(true);
    expect(isArtisticEffectId('nope')).toBe(false);
    expect(isArtisticEffectId(3)).toBe(false);
  });

  it('presets do filtro: IDs = o tipo, ≥ 10, cada um com rótulo pt-BR e valores válidos', () => {
    const all: Record<SlideFilterPresetId, true> = {
      memory: true,
      flashback: true,
      'black-white': true,
      noir: true,
      dream: true,
      night: true,
      sunset: true,
      cold: true,
      tension: true,
      horror: true,
      vhs: true,
      faded: true,
      'old-film': true,
      trance: true,
    };
    expect([...SLIDE_FILTER_PRESET_IDS].sort()).toEqual(Object.keys(all).sort());
    expect(SLIDE_FILTER_PRESETS.map((p) => p.id)).toEqual([...SLIDE_FILTER_PRESET_IDS]);
    expect(SLIDE_FILTER_PRESETS.length).toBeGreaterThanOrEqual(10);
    for (const p of SLIDE_FILTER_PRESETS) {
      expect(p.label.length).toBeGreaterThan(0);
      // os valores do preset, gravados como ajustes, passam no validador
      expect(errorsOf(validateSlide(withFilter(p.values)))).toEqual([]);
    }
  });
});

describe('ColorOp artistic', () => {
  it('aceita o mínimo e o completo; o projeto de antes continua válido', () => {
    expect(errorsOf(validateSlide(section().slides[0]))).toEqual([]);
    expect(errorsOf(validateSlide(withImageOps([{ op: 'artistic', effect: 'pencil-sketch' }])))).toEqual([]);
    const full: ColorOp[] = [
      { op: 'grayscale' },
      {
        op: 'artistic',
        effect: 'pixel-art',
        amount: 0.75,
        params: { cell: 0.02, palette: 'pico-8', outline: true, ink: '#102030' },
        seed: 42,
      },
    ];
    expect(errorsOf(validateSlide(withImageOps(full)))).toEqual([]);
  });

  it('recusa efeito desconhecido, mistura fora de 0..1, semente inválida e parâmetros ruins', () => {
    const bad = (op: Record<string, unknown>): string[] =>
      errorsOf(validateSlide(withImageOps([{ op: 'artistic', effect: 'marker', ...op }])));
    expect(bad({ effect: 'sketchy' }).join()).toMatch(/efeito artístico desconhecido/);
    expect(bad({ amount: 1.5 })).not.toEqual([]);
    expect(bad({ amount: -0.1 })).not.toEqual([]);
    expect(bad({ seed: -1 })).not.toEqual([]);
    expect(bad({ seed: 1.5 })).not.toEqual([]);
    expect(bad({ seed: ARTISTIC_LIMITS.seedMax + 1 })).not.toEqual([]);
    expect(bad({ params: { 'Bad-Key': 1 } })).not.toEqual([]);
    expect(bad({ params: { size: 'NÃO É COR' } })).not.toEqual([]);
    expect(bad({ params: { size: [1] } })).not.toEqual([]);
    expect(bad({ params: Object.fromEntries(Array.from({ length: 13 }, (_, i) => [`p${i}`, i])) })).not.toEqual([]);
    // campo estranho = AVISO (convenção do formato: erro de digitação sem quebrar compatibilidade)
    const extra = validateSlide(withImageOps([{ op: 'artistic', effect: 'marker', extra: 1 }]));
    expect(extra.warnings.map((w) => w.message).join()).toMatch(/campo desconhecido/);
  });

  it(`no máximo ${ARTISTIC_LIMITS.maxPerImage} efeitos artísticos por imagem`, () => {
    const op = { op: 'artistic', effect: 'blur' };
    expect(errorsOf(validateSlide(withImageOps([op, op, op])))).toEqual([]);
    expect(errorsOf(validateSlide(withImageOps([op, op, op, op]))).join()).toMatch(/no máximo 3/);
  });

  it('a chave da variante inclui a op nova (efeito, mistura, parâmetros e semente mudam a chave)', () => {
    const asset = 'b0bddbff73a4d537';
    const key = (op: ColorOp): string => imageVariantKey({ asset, colorOps: [op] });
    const base: ColorOp = { op: 'artistic', effect: 'film-grain' };
    const keys = [
      imageVariantKey({ asset }),
      key(base),
      key({ ...base, effect: 'blur' as ArtisticEffectId }),
      key({ ...base, amount: 0.5 }),
      key({ ...base, params: { size: 0.01 } }),
      key({ ...base, seed: 7 }),
    ];
    expect(new Set(keys).size).toBe(keys.length);
    // estável: a ordem das chaves do objeto não muda a chave
    expect(key({ op: 'artistic', effect: 'film-grain', seed: 7, amount: 0.5 })).toBe(
      key({ seed: 7, amount: 0.5, effect: 'film-grain', op: 'artistic' } as ColorOp),
    );
  });
});

describe('Slide.filter', () => {
  it('aceita preset puro, ajustes finos, camadas e null desligando a do preset', () => {
    expect(errorsOf(validateSlide(withFilter({ preset: 'memory' })))).toEqual([]);
    expect(
      errorsOf(
        validateSlide(
          withFilter({
            preset: 'horror',
            intensity: 0.5,
            scope: 'all',
            brightness: 1.2,
            hueRotate: -30,
            grain: null,
            tint: { color: '#336699', amount: 0.3, blend: 'overlay' },
            scanlines: { amount: 0.2, spacing: 2 },
          }),
        ),
      ),
    ).toEqual([]);
    const sf = section();
    (sf.slides[0] as Slide).filter = { preset: 'night' };
    expect(validateSectionFile(sf).ok).toBe(true);
  });

  it('recusa preset desconhecido, faixas e campos estranhos', () => {
    for (const f of [
      { preset: 'sepia-tone' },
      { intensity: 2 },
      { brightness: 4 },
      { blur: 30 },
      { hueRotate: 200 },
      { scope: 'ui' },
      { tint: { color: 'red', amount: 0.5 } },
      { tint: { color: '#FF0000', amount: 0.5, blend: 'darken' } },
      { vignette: { amount: 2 } },
      { scanlines: { amount: 0.5, spacing: 0 } },
    ])
      expect(errorsOf(validateSlide(withFilter(f))), JSON.stringify(f)).not.toEqual([]);
    expect(validateSlide(withFilter({ glitch: true })).warnings.length).toBeGreaterThan(0);
  });

  it('resolveSlideFilter: ausente/intensidade 0 = null; preset ← ajustes; camadas trocadas inteiras; intensidade', () => {
    expect(resolveSlideFilter(undefined)).toBeNull();
    expect(resolveSlideFilter({ preset: 'noir', intensity: 0 })).toBeNull();
    expect(resolveSlideFilter({})).toEqual(NEUTRAL_SLIDE_FILTER);
    const noir = slideFilterPreset('noir');
    expect(noir?.label).toBe('Noir');
    const r = resolveSlideFilter({ preset: 'noir', contrast: 2, grain: null });
    expect(r?.grayscale).toBe(1);
    expect(r?.contrast).toBe(2);
    expect(r?.grain).toBeNull();
    expect(r?.vignette).toEqual({ amount: 0.7, color: '#000000', size: 0.45, softness: 0.55 });
    const half = resolveSlideFilter({ preset: 'noir', intensity: 0.5 });
    expect(half?.grayscale).toBeCloseTo(0.5);
    expect(half?.contrast).toBeCloseTo(1.225);
    expect(half?.vignette?.amount).toBeCloseTo(0.35);
    expect(half?.scope).toBe('stage');
    const layer = resolveSlideFilter({ preset: 'memory', vignette: { amount: 0.2 } });
    expect(layer?.vignette).toEqual({ amount: 0.2, color: '#000000', size: 0.5, softness: 0.6 });
  });
});
