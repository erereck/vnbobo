// @vitest-environment node
/**
 * F8.05 — o script de contraste: todo par texto/superfície do tema de EXEMPLO (as duas paletas) ≥ 4,5:1 (o anel de
 * foco ≥ 3:1), e um tema abaixo é apontado pelo relatório E pelo validador do formato (aviso `theme.lowContrast`, a
 * mesma `contrastRatio`). Dados sintéticos: a fixture `minimal` do formato com um tema inventado.
 */
import {
  checkProjectIntegrity,
  themeContrastIssues,
  type PlayerTheme,
  type Project,
  type SectionFile,
} from '@vnbobo/format';
import { describe, expect, it } from 'vitest';
import { loadMinimal } from '../../format/test/fixture.ts';
import { EXAMPLE_THEME, themeContrastReport } from '../src/theme/index.ts';

function withTheme(theme: PlayerTheme): { project: Project; sections: SectionFile[] } {
  const { project, section } = loadMinimal();
  const p = structuredClone(project) as Project;
  p.player.theme = theme;
  return { project: p, sections: [structuredClone(section) as SectionFile] };
}

describe('F8.05 — contraste do tema', () => {
  it('tema de exemplo: TODOS os pares das duas paletas passam (texto ≥ 4,5:1, foco ≥ 3:1)', () => {
    const report = themeContrastReport(EXAMPLE_THEME);
    // 6 pares do formato + botão principal + erro (2) + foco (2), nas duas paletas
    expect(report).toHaveLength(22);
    expect(report.filter((r) => !r.ok)).toEqual([]);
    // o menor par de texto (registrado no CONTRACT)
    const minText = Math.min(...report.filter((r) => r.min === 4.5).map((r) => r.ratio));
    expect(minText).toBeGreaterThanOrEqual(4.5);
    // o validador do formato concorda: nenhum aviso de contraste
    const { project, sections } = withTheme(EXAMPLE_THEME);
    expect(checkProjectIntegrity(project, sections).filter((i) => i.code === 'theme.lowContrast')).toEqual([]);
  });

  it('tema com pouco contraste: o relatório aponta os pares e o validador AVISA (theme.lowContrast)', () => {
    const low: PlayerTheme = {
      ...EXAMPLE_THEME,
      colors: { ...EXAMPLE_THEME.colors, textMuted: '#4A4560', danger: '#5A2A2A' },
    };
    const bad = themeContrastReport(low).filter((r) => !r.ok);
    expect(bad.map((r) => `${r.palette} ${r.pair}`)).toEqual([
      'colors textMuted/bg',
      'colors textMuted/surface',
      'colors textMuted/surfaceRaised',
      'colors danger/surface',
      'colors danger/bg',
    ]);
    const { project, sections } = withTheme(low);
    const warn = checkProjectIntegrity(project, sections).filter((i) => i.code === 'theme.lowContrast');
    expect(warn).toHaveLength(3);
    expect(warn.every((w) => w.severity === 'warning')).toBe(true);
    // os pares do formato no relatório têm a MESMA razão que o validador mede
    for (const i of themeContrastIssues(low)) {
      const r = themeContrastReport(low).find((x) => x.palette === i.palette && x.pair === `${i.text}/${i.surface}`);
      expect(r?.ratio).toBe(i.ratio);
    }
  });

  it('o texto do botão principal é o de maior contraste sobre o destaque (accent claro → texto escuro)', () => {
    const r = themeContrastReport(EXAMPLE_THEME).find((x) => x.palette === 'colors' && x.pair === 'onAccent/accent');
    expect(r?.ok).toBe(true);
  });
});
