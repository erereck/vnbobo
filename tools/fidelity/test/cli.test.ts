/**
 * `vnbobo fidelity` (packages/cli/src/commands/fidelity.ts, dono T12): faixas de slides, entradas do
 * catálogo, resumo no terminal e o índice de todos os projetos — sem navegador.
 */
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterAll, describe, expect, it } from 'vitest';
import type { Project, SectionFile } from '@vnbobo/format';
import {
  catalogInputs,
  fidelitySummaryLines,
  parseSlideSpec,
  selectSlides,
  writeFidelityIndex,
} from '../../../packages/cli/src/commands/fidelity.ts';
import { vnboboPaths } from '../../../packages/cli/src/paths.ts';
import type { SanityReport } from '../src/index.ts';
import { baseSlide } from './synthetic.ts';

const tmp = mkdtempSync(join(tmpdir(), 'vnbobo-fidelity-cli-'));
afterAll(() => rmSync(tmp, { recursive: true, force: true }));

const slide = (id: string, index: number) => ({
  ...baseSlide(),
  id,
  origin: { file: 'x.pptx', index, sldId: Number(id.split('.s')[1]) },
});
const loaded = {
  dir: tmp,
  project: { chapters: [{ id: 'ep1' }, { id: 'ep2' }] } as unknown as Project,
  sections: [
    {
      format: 'novelo/1',
      chapter: 'ep1',
      section: 'a',
      slides: [slide('ep1.s256', 1), slide('ep1.s257', 2), slide('ep1.s258', 3)],
    },
    { format: 'novelo/1', chapter: 'ep2', section: 'a', slides: [slide('ep2.s256', 1), slide('ep2.s300', 2)] },
  ] as SectionFile[],
  migrations: [],
  integrityErrors: [],
  integrityWarnings: [],
};

describe('seleção de slides', () => {
  it('faixas de posição e IDs; inválidos são erro de uso', () => {
    expect(parseSlideSpec('1-3, 7,ep1.s256')).toEqual({
      ranges: [
        [1, 3],
        [7, 7],
      ],
      ids: new Set(['ep1.s256']),
    });
    expect(() => parseSlideSpec('3-1')).toThrow(/faixa inválida/);
    expect(() => parseSlideSpec('abc')).toThrow(/não é posição/);
  });

  it('capítulo + posições (origin.index), sem filtro = todos', () => {
    expect(selectSlides(loaded, undefined, undefined)).toBeUndefined();
    expect(selectSlides(loaded, 'ep1', '2-3')).toEqual(['ep1.s257', 'ep1.s258']);
    expect(selectSlides(loaded, undefined, '2')).toEqual(['ep1.s257', 'ep2.s300']);
    expect(selectSlides(loaded, 'ep2', undefined)).toEqual(['ep2.s256', 'ep2.s300']);
    expect(() => selectSlides(loaded, 'ep9', undefined)).toThrow(/não existe/);
    expect(() => selectSlides(loaded, 'ep1', '40')).toThrow(/nenhum slide/);
  });
});

describe('entradas do catálogo e saídas', () => {
  it('renders por capítulo; XML original só quando o despejo existe', () => {
    const paths = vnboboPaths(tmp);
    mkdirSync(join(paths.local, 'extract', 'k_ep1', 'raw'), { recursive: true });
    const inputs = catalogInputs(
      {
        title: 'X',
        profile: 'generic',
        sources: [
          { chapter: 'ep1', file: 'a.pptm', renders: 'k_ep1' },
          { chapter: 'ep2', file: 'b.pptm', renders: 'k_ep2' },
          { chapter: 'ep3', file: 'c.pptm' },
        ],
      },
      paths,
    );
    expect(Object.keys(inputs.renders)).toEqual(['ep1', 'ep2']);
    expect(inputs.renders['ep1']).toBe(join(paths.renders, 'k_ep1'));
    expect(Object.keys(inputs.xml)).toEqual(['ep1']);
  });

  const sanity = (projectId: string, erro: number): SanityReport => ({
    format: 'novelo-sanity/1',
    run: {
      projectId,
      generatedAt: 'g',
      mode: 'static',
      baseUrl: 'u',
      player: 'p',
      durationMs: 1500,
      slides: 2,
      captured: 1,
      cached: 1,
      failed: 0,
      noXml: [],
      noRenders: [],
    },
    summary: { generatedAt: 'g', mode: 'static', meanDiff: 0.0321, slides: [] },
    totals: {
      bySeverity: { erro, aviso: 1, info: 0 },
      byCategory: { texto: { erro, aviso: 1, info: 0, slides: 1 } },
      byCode: { 'text.cut': erro, 'text.overflow': 1 },
      slidesWithFindings: 1,
    },
    slides: [
      {
        slideId: 'ep1.s257',
        chapter: 'ep1',
        section: 'a',
        index: 2,
        hidden: false,
        findings: [
          {
            code: 'text.cut',
            category: 'texto',
            layer: 'render',
            severity: 'erro',
            message: 'texto de ep1.s257/3 sai do slide',
          },
        ],
        known: [],
        score: 1000,
        pixels: { diff: 0.05, diffPixels: 10, diffLow: 0.02 },
      },
    ],
    transitions: [
      {
        type: 'push',
        dir: 'u',
        from: 'ep1.s256',
        to: 'ep1.s257',
        expectedKind: 'push',
        observedKind: 'push',
        expectedMs: 500,
        observedMs: 900,
        ok: false,
        note: 'duração',
      },
    ],
    features: [{ id: 'bounce', title: 'Bounce', occurrences: [], measures: {}, verdict: 'sem-ocorrencia', notes: [] }],
  });

  it('resumo no terminal: totais, categorias, transição diferente, conferências e piores slides', () => {
    const lines = fidelitySummaryLines(sanity('demo', 1)).join('\n');
    expect(lines).toMatch(/1 erro\(s\), 1 aviso\(s\)/);
    expect(lines).toMatch(/diferença média 3,21 %/);
    expect(lines).toMatch(/texto\s+1 erro · 1 aviso/);
    expect(lines).toMatch(/1 diferente\(s\): push u/);
    expect(lines).toMatch(/conferência: Bounce — sem-ocorrencia/);
    expect(lines).toMatch(/ep1\.s257 \(pos\. 2\).*text\.cut/);
  });

  it('índice de todos os projetos (links relativos; relatório ilegível fica de fora)', () => {
    const root = join(tmp, 'fidelity');
    for (const [id, erro] of [
      ['jogo-a', 2],
      ['jogo b', 0],
    ] as const) {
      mkdirSync(join(root, id), { recursive: true });
      writeFileSync(join(root, id, 'sanity.json'), JSON.stringify(sanity(id, erro)));
    }
    mkdirSync(join(root, 'quebrado'), { recursive: true });
    writeFileSync(join(root, 'quebrado', 'sanity.json'), '{');
    const out = writeFidelityIndex(root);
    const html = readFileSync(out ?? '', 'utf8');
    expect(html).toContain('href="jogo-a/index.html"');
    expect(html).toContain('href="jogo%20b/index.html"');
    expect(html).not.toContain('quebrado');
    expect(writeFidelityIndex(join(tmp, 'nao-existe'))).toBeNull();
  });
});
