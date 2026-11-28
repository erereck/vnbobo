import { describe, expect, it } from 'vitest';
import {
  GAME_PRESETS,
  hasPreset,
  listPresets,
  presetDefaults,
  resolveGeometry,
  UnknownPresetError,
} from '../src/index.ts';
import { PRESET_SOURCE } from '../src/presets.data.ts';
import { presetGuides } from '../src/presets.ts';
import { diffAgainstReference } from './helpers/compare.ts';
import { REFERENCES, type Adjust } from './helpers/reference.ts';
import { parsePath, pathNumbers } from './helpers/svg.ts';

/** As 3 proporções do critério: larga, alta, quadrada (+ um tamanho "real" quebrado). */
const SIZES: readonly (readonly [number, number])[] = [
  [100, 50],
  [50, 100],
  [80, 80],
  [237.5, 61.25],
];

describe('catálogo de presets', () => {
  it('tem os 187 valores de ST_ShapeType, em ordem alfabética e sem repetição', () => {
    const names = listPresets();
    expect(names).toHaveLength(187);
    expect(new Set(names).size).toBe(187);
    expect([...names].sort()).toEqual(names);
    expect(PRESET_SOURCE.presets).toBe(187);
  });

  it('inclui os 25 presets dos jogos e o upArrow (errata da fonte)', () => {
    for (const p of GAME_PRESETS) expect(hasPreset(p)).toBe(true);
    expect(GAME_PRESETS).toHaveLength(25);
    expect(hasPreset('upArrow')).toBe(true);
    expect(hasPreset('upDownArrow')).toBe(true);
  });

  it('hasPreset recusa nomes desconhecidos e propriedades do protótipo', () => {
    expect(hasPreset('naoExiste')).toBe(false);
    expect(hasPreset('toString')).toBe(false);
    expect(hasPreset('__proto__')).toBe(false);
    expect(hasPreset('')).toBe(false);
  });

  it('presetDefaults devolve o avLst do padrão (cópia)', () => {
    expect(presetDefaults('roundRect')).toEqual({ adj: 16667 });
    expect(presetDefaults('rect')).toEqual({});
    expect(presetDefaults('wedgeRoundRectCallout')).toEqual({ adj1: -20833, adj2: 62500, adj3: 16667 });
    expect(presetDefaults('pentagon')).toEqual({ hf: 105146, vf: 110557 });
    expect(presetDefaults('noSmoking')).toEqual({ adj: 18750 });
    const d = presetDefaults('donut');
    d['adj'] = 1;
    expect(presetDefaults('donut')).toEqual({ adj: 25000 });
  });

  it('preset desconhecido → UnknownPresetError (resolveGeometry e presetDefaults)', () => {
    expect(() => resolveGeometry({ preset: 'naoExiste' }, 10, 10)).toThrow(UnknownPresetError);
    expect(() => presetDefaults('toString')).toThrow(UnknownPresetError);
    try {
      resolveGeometry({ preset: 'naoExiste' }, 10, 10);
    } catch (err) {
      expect((err as UnknownPresetError).preset).toBe('naoExiste');
    }
  });
});

describe('todos os 187 presets resolvem', () => {
  const names = listPresets();
  const sizes = [...SIZES, [1, 1000], [1000, 1], [0, 50], [50, 0], [0, 0]] as const;

  it.each(names)('%s: caminhos válidos em 9 tamanhos (inclusive degenerados)', (name) => {
    for (const [w, h] of sizes) {
      const g = resolveGeometry({ preset: name }, w, h);
      expect(g.paths.length).toBeGreaterThan(0);
      for (const p of g.paths) {
        expect(p.d.startsWith('M')).toBe(true);
        expect(p.d).not.toMatch(/NaN|Infinity|undefined|e[-+]/);
        // Analisável e com números finitos.
        for (const n of pathNumbers(p.d)) expect(Number.isFinite(n)).toBe(true);
      }
      for (const v of Object.values(g.textRect)) expect(Number.isFinite(v)).toBe(true);
      expect(g.textRect.w).toBeGreaterThanOrEqual(0);
      expect(g.textRect.h).toBeGreaterThanOrEqual(0);
    }
  });

  it.each(names)('%s: homogêneo (avaliar em pt = avaliar em EMU ÷ 12 700)', (name) => {
    for (const [w, h] of SIZES) {
      const pt = resolveGeometry({ preset: name }, w, h);
      const emu = resolveGeometry({ preset: name }, w * 12700, h * 12700);
      pt.paths.forEach((p, i) => {
        const a = pathNumbers(p.d);
        const b = pathNumbers((emu.paths[i] as { d: string }).d).map((v) => v / 12700);
        expect(b).toHaveLength(a.length);
        a.forEach((v, j) => expect(Math.abs(v - (b[j] as number))).toBeLessThan(0.002));
      });
    }
  });

  it.each(names)('%s: com ajustes extremos não quebra', (name) => {
    const defaults = presetDefaults(name);
    for (const k of [-1e6, 0, 1e6]) {
      const adjust = Object.fromEntries(Object.keys(defaults).map((n) => [n, k]));
      const g = resolveGeometry({ preset: name, adjust }, 120, 70);
      for (const p of g.paths) expect(p.d).not.toMatch(/NaN|Infinity/);
    }
  });

  it('snapshot do `d` de cada preset em 100×50', () => {
    const all = Object.fromEntries(
      names.map((n) => {
        const g = resolveGeometry({ preset: n }, 100, 50);
        const r = g.textRect;
        return [
          n,
          {
            paths: g.paths.map((p) => `${p.fill}${p.stroke ? '' : ' (sem contorno)'}: ${p.d}`),
            textRect: [r.x, r.y, r.w, r.h].map((v) => Math.round(v * 1000) / 1000).join(' '),
          },
        ];
      }),
    );
    expect(all).toMatchSnapshot();
  });
});

describe('presets: casos conhecidos', () => {
  it('rect 100×50 → "M0,0 L100,0 L100,50 L0,50 Z" e textRect = caixa inteira', () => {
    expect(resolveGeometry({ preset: 'rect' }, 100, 50)).toEqual({
      paths: [{ d: 'M0,0 L100,0 L100,50 L0,50 Z', fill: 'norm', stroke: true }],
      textRect: { x: 0, y: 0, w: 100, h: 50 },
    });
  });

  it('roundRect com adj padrão (16667) gera arcos de raio 0,16667·min(w,h)', () => {
    const g = resolveGeometry({ preset: 'roundRect' }, 200, 60);
    const arcs = parsePath(g.paths[0]?.d ?? '').filter((s) => s.c === 'A');
    expect(arcs).toHaveLength(4);
    for (const a of arcs) {
      expect(a.rx).toBeCloseTo(10, 2);
      expect(a.ry).toBeCloseTo(10, 2);
    }
  });

  it('ajuste do objeto sobrepõe o padrão; nome que o preset não declara é ignorado', () => {
    const g = presetGuides('roundRect', 100, 50, { adj: 50000, w: 999, adj9: 1 });
    expect(g.get('adj')).toBe(50000);
    expect(g.get('x1')).toBe(25);
    expect(g.get('w')).toBe(100);
    expect(g.has('adj9')).toBe(false);
    // Ajuste não finito → padrão.
    expect(presetGuides('roundRect', 100, 50, { adj: Number.NaN }).get('adj')).toBe(16667);
  });

  it('ajuste fora da faixa é limitado pelo `pin` do preset', () => {
    const big = resolveGeometry({ preset: 'roundRect', adjust: { adj: 90000 } }, 100, 50);
    const max = resolveGeometry({ preset: 'roundRect', adjust: { adj: 50000 } }, 100, 50);
    expect(big).toEqual(max);
  });

  it('upArrow = downArrow espelhada na vertical (confere a errata transcrita)', () => {
    for (const [w, h] of SIZES) {
      for (const adjust of [undefined, { adj1: 30000, adj2: 80000 }, { adj1: 90000, adj2: 10000 }]) {
        const up = resolveGeometry(adjust ? { preset: 'upArrow', adjust } : { preset: 'upArrow' }, w, h);
        const down = resolveGeometry(adjust ? { preset: 'downArrow', adjust } : { preset: 'downArrow' }, w, h);
        const pts = (d: string): string[] =>
          parsePath(d)
            .filter((s) => s.c !== 'Z')
            .map((s) => `${s.to[0].toFixed(2)},${s.to[1].toFixed(2)}`)
            .sort();
        const mirrored = parsePath(down.paths[0]?.d ?? '')
          .filter((s) => s.c !== 'Z')
          .map((s) => `${s.to[0].toFixed(2)},${(h - s.to[1]).toFixed(2)}`)
          .sort();
        expect(pts(up.paths[0]?.d ?? '')).toEqual(mirrored);
        const r = up.textRect;
        const rd = down.textRect;
        expect(r.x).toBeCloseTo(rd.x, 6);
        expect(r.w).toBeCloseTo(rd.w, 6);
        expect(r.y).toBeCloseTo(h - (rd.y + rd.h), 6);
        expect(r.h).toBeCloseTo(rd.h, 6);
      }
    }
  });

  it('forma de largura/altura zero vira caminho degenerado (sem NaN)', () => {
    expect(resolveGeometry({ preset: 'ellipse' }, 0, 40).paths[0]?.d).toBe('M0,20 L0,0 L0,20 L0,40 L0,20 Z');
    expect(resolveGeometry({ preset: 'line' }, 100, 0).paths[0]?.d).toBe('M0,0 L100,0');
  });
});

/** Variações de ajuste testadas além do padrão (casos de cada lado das escolhas `?:`). */
const ADJUST_CASES: Readonly<Record<string, readonly Adjust[]>> = {
  roundRect: [{ adj: 0 }, { adj: 50000 }, { adj: 70000 }, { adj: 5000 }],
  triangle: [{ adj: 0 }, { adj: 100000 }, { adj: 30000 }],
  notchedRightArrow: [
    { adj1: 30000, adj2: 80000 },
    { adj1: 100000, adj2: 0 },
  ],
  round2SameRect: [
    { adj1: 30000, adj2: 10000 },
    { adj1: 0, adj2: 20000 },
    { adj1: 50000, adj2: 50000 },
  ],
  rightArrow: [
    { adj1: 70000, adj2: 30000 },
    { adj1: 20000, adj2: 150000 },
  ],
  pentagon: [],
  chevron: [{ adj: 20000 }, { adj: 300000 }, { adj: 0 }],
  trapezoid: [{ adj: 40000 }, { adj: 0 }, { adj: 90000 }],
  foldedCorner: [{ adj: 30000 }, { adj: 0 }],
  wedgeRoundRectCallout: [
    { adj1: 40000, adj2: -10000, adj3: 10000 }, // ponta à direita
    { adj1: -60000, adj2: 5000, adj3: 16667 }, // à esquerda
    { adj1: 10000, adj2: -80000, adj3: 16667 }, // em cima
    { adj1: 0, adj2: 0, adj3: 0 }, // ponta no centro, sem cantos
  ],
  cube: [{ adj: 50000 }, { adj: 0 }],
  mathMultiply: [{ adj1: 40000 }, { adj1: 10000 }],
  snip2SameRect: [
    { adj1: 10000, adj2: 25000 },
    { adj1: 0, adj2: 0 },
  ],
  plus: [{ adj: 40000 }, { adj: 0 }],
  verticalScroll: [{ adj: 20000 }, { adj: 25000 }],
  horizontalScroll: [{ adj: 20000 }, { adj: 25000 }],
  wedgeEllipseCallout: [
    { adj1: 40000, adj2: -70000 },
    { adj1: -60000, adj2: -20000 },
    { adj1: 70000, adj2: 10000 },
  ],
  noSmoking: [{ adj: 10000 }, { adj: 30000 }],
  mathPlus: [{ adj1: 50000 }, { adj1: 73490 }],
  donut: [{ adj: 10000 }, { adj: 40000 }],
  parallelogram: [{ adj: 60000 }, { adj: 0 }],
};

describe('os 25 presets dos jogos batem com a avaliação de referência (tolerância 0,01 pt)', () => {
  it('há referência para cada preset dos jogos', () => {
    expect(Object.keys(REFERENCES).sort()).toEqual([...GAME_PRESETS].sort());
  });

  it.each([...GAME_PRESETS])('%s em 3 proporções (+1 tamanho real), padrão e ajustes', (name) => {
    const reference = REFERENCES[name];
    if (!reference) throw new Error(`sem referência para ${name}`);
    const cases: (Adjust | undefined)[] = [undefined, ...(ADJUST_CASES[name] ?? [])];
    let checked = 0;
    for (const [w, h] of SIZES) {
      for (const adjust of cases) {
        const actual = resolveGeometry(adjust ? { preset: name, adjust } : { preset: name }, w, h);
        const problems = diffAgainstReference(actual, reference(w, h, adjust));
        expect(problems, `${name} ${w}×${h} ${JSON.stringify(adjust ?? 'padrão')}`).toEqual([]);
        checked++;
      }
    }
    expect(checked).toBe(SIZES.length * cases.length);
  });
});
