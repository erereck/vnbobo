/**
 * W15 (AC1, achado de produto): o relatório da importação que o amigo lê depois de importar o .pptm dele — texto para
 * quem não programa em TODO código do catálogo (`WARNING_TEXTS`), sem jargão; plural certo.
 */
import { describe, expect, it } from 'vitest';
import { WARNING_CODES, type ImportReport } from '@vnbobo/format';
import { countText, reportGroups, WARNING_TEXTS } from '../src/import/report.ts';

/** O que o achado da AC1 viu no painel e não pode voltar (nomes internos, XML, terminal, decisões). */
const JARGON =
  /\.wdp|JPEG XR|blip|prstTxWarp|origin\.raw|bldP|sourceHash|\bPatch\b|\bshape\b|Shape técnico|DECISOES|JSON|useBgFill|checkProjectIntegrity|ppaction|p14:|a14:|scene3d|renderer|vnbobo verify|--json|report\.json/i;

describe('relatório da importação para quem não programa (W15)', () => {
  it('todo código do catálogo tem texto, e nenhum tem jargão', () => {
    expect(Object.keys(WARNING_TEXTS).sort()).toEqual(Object.keys(WARNING_CODES).sort());
    for (const [code, text] of Object.entries(WARNING_TEXTS)) {
      expect(text, code).not.toMatch(JARGON);
      expect(text.length, code).toBeGreaterThan(15);
    }
    // o catálogo técnico tinha (é por isso que o editor não o mostra mais)
    expect(Object.values(WARNING_CODES).some((d) => JARGON.test(d.description))).toBe(true);
  });

  it('o grupo mostra o texto para leigos e guarda o técnico para a dica', () => {
    const report = {
      warnings: [{ code: 'image.wdpIgnored', severity: 'info', message: 'x', slideId: 'c.s1' }],
    } as unknown as Pick<ImportReport, 'warnings'>;
    const [g] = reportGroups(report);
    expect(g?.description).toBe('Efeito de edição de imagem do PowerPoint já aplicado na imagem (nada a fazer).');
    expect(g?.technical).toBe(WARNING_CODES['image.wdpIgnored'].description);
  });

  it('singular e plural', () => {
    expect(countText(1, 'informação', 'informações')).toBe('1 informação');
    expect(countText(0, 'erro', 'erros')).toBe('0 erros');
    expect(countText(1234, 'aviso', 'avisos')).toBe('1.234 avisos');
  });
});
