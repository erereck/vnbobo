/**
 * Presets do ECMA-376 (`ST_ShapeType`): consulta e resolução para SVG.
 *
 * As definições vêm de `presets.data.ts` (gerado de `presetShapeDefinitions.xml`; ver
 * `scripts/gen-presets.ts`). Cada preset é compilado (fórmulas separadas) uma vez, na
 * primeira utilização, e avaliado a cada tamanho pedido.
 *
 * Avaliação (a mesma ordem do PowerPoint): guias embutidas da caixa `w × h` → ajustes
 * (`avLst`: o valor do objeto, se ele trouxer um ajuste com aquele nome; senão o padrão do
 * preset) → `gdLst` em ordem → caminhos e retângulo de texto. Ajustes com nomes que o preset
 * não declara são ignorados (não sobrepõem guias embutidas).
 */
import type { PathCommand } from '@vnbobo/format';
import { UnknownPresetError } from './errors.ts';
import { builtinGuides, compileFormula, evaluateFormula, resolveValue, type CompiledFormula } from './formula.ts';
import { commandsToSvgPath } from './path.ts';
import { PRESET_DEFINITIONS } from './presets.data.ts';
import type { PresetCommand, PresetDefinition, PresetValue, ResolvedGeometry } from './types.ts';

interface CompiledPreset {
  readonly def: PresetDefinition;
  readonly av: readonly (readonly [string, CompiledFormula])[];
  readonly gd: readonly (readonly [string, CompiledFormula])[];
  readonly defaults: Readonly<Record<string, number>>;
}

const compiledCache = new Map<string, CompiledPreset>();

function compiledPreset(name: string): CompiledPreset {
  const cached = compiledCache.get(name);
  if (cached) return cached;
  if (!hasPreset(name)) throw new UnknownPresetError(name);
  const def = PRESET_DEFINITIONS[name] as PresetDefinition;
  const av = def.av.map(([n, f]) => [n, compileFormula(f)] as const);
  const gd = def.gd.map(([n, f]) => [n, compileFormula(f)] as const);
  const defaults: Record<string, number> = {};
  const empty = new Map<string, number>();
  for (const [n, f] of av) defaults[n] = evaluateFormula(f, empty);
  const c: CompiledPreset = { def, av, gd, defaults };
  compiledCache.set(name, c);
  return c;
}

/** Existe definição para este preset? */
export function hasPreset(name: string): boolean {
  return Object.hasOwn(PRESET_DEFINITIONS, name);
}

/** Nomes de todos os presets disponíveis (os 187 do ECMA-376), em ordem alfabética. */
export function listPresets(): string[] {
  return Object.keys(PRESET_DEFINITIONS).sort();
}

/**
 * Valores padrão de ajuste (`avLst`) de um preset, ex. `roundRect` → `{ adj: 16667 }`.
 * Preset sem ajustes → `{}`. Desconhecido → `UnknownPresetError`.
 */
export function presetDefaults(name: string): Record<string, number> {
  return { ...compiledPreset(name).defaults };
}

/**
 * Ambiente completo de guias de um preset numa caixa `w × h` (embutidas + ajustes + `gdLst`).
 * Para testes e para o editor (alças, F4). Desconhecido → `UnknownPresetError`.
 */
export function presetGuides(
  name: string,
  w: number,
  h: number,
  adjust?: Readonly<Record<string, number>>,
): Map<string, number> {
  const c = compiledPreset(name);
  const env = builtinGuides(w, h);
  for (const [n, f] of c.av) {
    const given = adjust && Object.hasOwn(adjust, n) ? adjust[n] : undefined;
    env.set(n, typeof given === 'number' && Number.isFinite(given) ? given : evaluateFormula(f, env));
  }
  for (const [n, f] of c.gd) env.set(n, evaluateFormula(f, env));
  return env;
}

function toPathCommands(cmds: readonly PresetCommand[], env: ReadonlyMap<string, number>): PathCommand[] {
  const v = (x: PresetValue): number => resolveValue(x, env);
  return cmds.map((c): PathCommand => {
    switch (c[0]) {
      case 'M':
        return ['M', v(c[1]), v(c[2])];
      case 'L':
        return ['L', v(c[1]), v(c[2])];
      case 'C':
        return ['C', v(c[1]), v(c[2]), v(c[3]), v(c[4]), v(c[5]), v(c[6])];
      case 'Q':
        return ['Q', v(c[1]), v(c[2]), v(c[3]), v(c[4])];
      case 'A':
        // Ângulos do XML (1/60 000 de grau) → graus, como no formato.
        return ['A', v(c[1]), v(c[2]), v(c[3]) / 60000, v(c[4]) / 60000];
      case 'Z':
        return ['Z'];
    }
  });
}

/**
 * Resolve um preset na caixa `w × h` (pt). `adjust` = `avLst` do objeto (unidades OOXML do
 * preset). Desconhecido → `UnknownPresetError`.
 */
export function resolvePreset(
  name: string,
  w: number,
  h: number,
  adjust?: Readonly<Record<string, number>>,
): ResolvedGeometry {
  const { def } = compiledPreset(name);
  const env = presetGuides(name, w, h, adjust);
  const paths = def.paths.map((p) => ({
    d: commandsToSvgPath(toPathCommands(p.cmds, env), p.w ?? w, p.h ?? h, w, h),
    fill: p.fill ?? ('norm' as const),
    stroke: p.stroke ?? true,
  }));
  if (!def.rect) return { paths, textRect: { x: 0, y: 0, w, h } };
  const [l, t, r, b] = def.rect.map((x) => resolveValue(x, env)) as [number, number, number, number];
  return {
    paths,
    textRect: { x: Math.min(l, r), y: Math.min(t, b), w: Math.abs(r - l), h: Math.abs(b - t) },
  };
}
