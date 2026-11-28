/**
 * API pública de `@vnbobo/geometry` (o que render, importador e editor importam). Os detalhes
 * ficam em `formula.test.ts`, `path.test.ts`, `presets.test.ts`, `custom.test.ts`,
 * `presets-data.test.ts` e `real-data.test.ts`.
 */
import { NotImplementedError } from '@vnbobo/format';
import { describe, expect, it } from 'vitest';
import * as geometry from '../src/index.ts';

describe('@vnbobo/geometry — API pública', () => {
  it('exporta exatamente a API do contrato', () => {
    expect(Object.keys(geometry).sort()).toEqual(
      [
        'GAME_PRESETS',
        'GeometryFormulaError',
        'UnknownPresetError',
        'commandsToSvgPath',
        'evaluateCustomGeometry',
        'evaluateGuides',
        'hasPreset',
        'listPresets',
        'presetDefaults',
        'resolveGeometry',
      ].sort(),
    );
  });

  it('lista os presets usados nos jogos', () => {
    expect(geometry.GAME_PRESETS).toContain('notchedRightArrow');
  });

  it('nenhuma função pública é stub (zero NotImplementedError)', () => {
    const calls: (() => unknown)[] = [
      () => geometry.resolveGeometry({ preset: 'rect' }, 10, 10),
      () => geometry.resolveGeometry({ custom: { paths: [{ w: 1, h: 1, commands: [['M', 0, 0]] }] } }, 10, 10),
      () => geometry.hasPreset('rect'),
      () => geometry.listPresets(),
      () => geometry.presetDefaults('rect'),
      () => geometry.commandsToSvgPath([['M', 0, 0]], 1, 1, 1, 1),
      () => geometry.evaluateGuides([], { w: 1, h: 1 }),
      () => geometry.evaluateCustomGeometry({ avLst: [], gdLst: [], paths: [] }, 10, 10),
    ];
    for (const call of calls) {
      try {
        call();
      } catch (err) {
        expect(err).not.toBeInstanceOf(NotImplementedError);
        throw err;
      }
    }
  });

  it('erros têm nome próprio (para o importador distinguir)', () => {
    expect(new geometry.UnknownPresetError('x').name).toBe('UnknownPresetError');
    expect(new geometry.GeometryFormulaError('m', 'f').name).toBe('GeometryFormulaError');
    expect(new geometry.GeometryFormulaError('m', 'f').formula).toBe('f');
  });
});
