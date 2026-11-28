/**
 * Escala (critério da F8.03a): o compilador PURO compila o roteiro sintético de ~15 capítulos, 150 cenas, 10 mil falas
 * e ~1.500 imagens em ≤ 5 s (mediana de 3) e um capítulo em ≤ 1 s; o resultado valida e recompilar = mesmos bytes.
 * As medidas oficiais (máquina e carga) vão para o CONTRACT.md; aqui o teste prende os limites.
 */
import { serializeDocument } from '@vnbobo/format';
import { describe, expect, it } from 'vitest';
import { compileScreenplay, type CompileResult } from '../src/index.ts';
import { generateScreenplay } from './gen.ts';
import { errorsOf, formatProblems, parseAll } from './support.ts';

const median = (xs: number[]): number => [...xs].sort((a, b) => a - b)[Math.floor(xs.length / 2)] as number;

describe('escala: roteiro sintético de ~10 mil falas', { timeout: 180_000 }, () => {
  const g = generateScreenplay();
  const run = (sources = g.sources, chapters = g.config.capitulos): { r: CompileResult; ms: number } => {
    const t0 = performance.now();
    const { scenes } = parseAll(sources);
    const r = compileScreenplay({
      scenes,
      config: { ...g.config, capitulos: chapters ?? [] },
      cast: g.cast,
      catalog: g.catalog,
    });
    return { r, ms: performance.now() - t0 };
  };

  it('o tamanho do roteiro gerado', () => {
    expect(g.sources.length).toBe(150);
    expect(g.boxes).toBeGreaterThan(10_000);
    expect(g.images).toBeGreaterThanOrEqual(1_400);
  });

  it('analisar + compilar tudo em ≤ 5 s (mediana de 3), um capítulo em ≤ 1 s; valida; mesmos bytes', () => {
    const runs = [run(), run(), run()];
    const ms = median(runs.map((x) => x.ms));
    const r = runs[0]?.r as CompileResult;
    expect(errorsOf(r)).toEqual([]);
    expect(r.sections.reduce((n, s) => n + s.slides.length, 0)).toBeGreaterThanOrEqual(g.boxes);
    // o critério é a MEDIANA de 3 (correção final da F8.03a: antes, a melhor das 3); a folga é grande (~0,6 s com a
    // máquina livre, ~1,1 s disputada) e a medida oficial, com a máquina anotada, vai para o CONTRACT.md
    expect(ms).toBeLessThanOrEqual(5_000);
    const bytes = (x: CompileResult): string =>
      serializeDocument(x.project) + x.sections.map((s) => serializeDocument(s)).join('');
    expect(bytes(runs[1]?.r as CompileResult)).toBe(bytes(r));
    const cap = g.config.capitulos?.[0];
    const cap1 = g.sources.filter((s) => s.name.startsWith('cap1/'));
    const one = [0, 1, 2].map(() => run(cap1, cap ? [cap] : []));
    expect(median(one.map((x) => x.ms))).toBeLessThanOrEqual(1_000);
    expect(formatProblems(r.project, r.sections)).toEqual([]);
    console.log(
      `[escala] ${g.boxes} caixas, ${g.images} imagens: compilar ${runs.map((x) => x.ms.toFixed(0)).join('/')} ms (mediana ${ms.toFixed(0)}); um capítulo ${one.map((x) => x.ms.toFixed(0)).join('/')} ms`,
    );
  });
});
