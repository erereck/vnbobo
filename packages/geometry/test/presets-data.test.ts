/**
 * Proveniência dos dados: `src/presets.data.ts` (commitado) é EXATAMENTE o que o gerador produz
 * hoje a partir do `presetShapeDefinitions.xml` do `modern-openxml` — ninguém editou à mão.
 */
import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import {
  ERRATA_PRESETS_XML,
  loadPresetSource,
  parsePresetDefinitions,
  renderPresetsModule,
  ST_SHAPE_TYPE_COUNT,
} from '../scripts/presets-source.ts';
import { PRESET_DEFINITIONS, PRESET_SOURCE } from '../src/presets.data.ts';

describe('presets.data.ts gerado do ECMA-376', () => {
  const { xml, info } = loadPresetSource();
  const parsed = parsePresetDefinitions(xml);

  it('o arquivo commitado é idêntico à saída do gerador (sem deriva)', () => {
    const committed = readFileSync(new URL('../src/presets.data.ts', import.meta.url), 'utf8').replace(/\r\n/g, '\n');
    expect(committed).toBe(renderPresetsModule(parsed, info));
  });

  it('a proveniência citada bate com a fonte instalada', () => {
    expect(PRESET_SOURCE).toEqual({ ...info, presets: ST_SHAPE_TYPE_COUNT });
    expect(info.package).toBe('modern-openxml');
    expect(info.license).toBe('MIT');
    expect(info.sha256).toMatch(/^[0-9a-f]{64}$/);
  });

  it('a fonte tem 187 elementos com upDownArrow duplicado e sem upArrow (errata documentada)', () => {
    expect(parsed.definitions.size).toBe(187);
    expect(parsed.notes.some((n) => n.includes('"upDownArrow" aparece duplicado'))).toBe(true);
    expect(parsed.notes.some((n) => n.includes('"upArrow" ausente na fonte'))).toBe(true);
    expect(Object.keys(PRESET_DEFINITIONS)).toHaveLength(187);
  });

  it('a errata só entra quando falta na fonte', () => {
    const withUp = xml.replace(
      '</presetShapeDefinitons>',
      `${ERRATA_PRESETS_XML.slice(23, -24)}</presetShapeDefinitons>`,
    );
    // Com upArrow presente, a errata é ignorada; o conjunto final é o mesmo.
    const p = parsePresetDefinitions(withUp);
    expect(p.definitions.size).toBe(187);
    expect(p.notes.some((n) => n.includes('errata "upArrow" ignorada'))).toBe(true);
  });

  it('a validação do gerador recusa definição inconsistente', () => {
    const broken = xml.replace('<gd name="a" fmla="pin 0 adj 50000" />', '<gd name="a" fmla="pin 0 nada 50000" />');
    expect(broken).not.toBe(xml);
    expect(() => parsePresetDefinitions(broken)).toThrow(/guia indefinida "nada"/);
  });
});
