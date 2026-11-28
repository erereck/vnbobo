// @vitest-environment node
/**
 * BLOCOS DE FALAS nos jogos REAIS (V09 — docs/PLANO_F5.md, V09), em CÓPIAS dos JSON de `local/projects` (`skipIf`;
 * nada dos jogos no repositório):
 *
 * - os 3 jogos como estão (sem nenhum slide vinculado): 0 bloco, 0 selo, as MESMAS linhas da faixa — a camada não
 *   custa nada a quem não usa a F5;
 * - critério da V09: o ep1 do SUB COMPACTADO (a proposta da V07a — `detectCompaction` + `applyProposal`, o que a V07
 *   grava) em ≤ 100 blocos = o GABARITO independente; registrados também a regra PURA do plano (um bloco por cena) e a
 *   "conversa" da 1ª entrega; com todos recolhidos, quantas linhas a faixa do ep1 tem (contra 1.071);
 * - os 3 jogos compactados inteiros: blocos por capítulo (registro) e o custo de `blocksOf`.
 */
import { cpSync, existsSync, mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { performance } from 'node:perf_hooks';
import type { Project, SectionFile } from '@vnbobo/format';
import { afterAll, describe, expect, it } from 'vitest';
import { applyProposal, detectCompaction } from '../src/compact/detect.ts';
import { createDoc, orderedSlideIds, type EditorDoc } from '../src/doc/model.ts';
import { blockLines, blocksOf, collapseRows, hasLinkedSlides, linkBadge } from '../src/thumbnails/blocks/model.ts';
import { buildRows, rowMetrics, type ThumbRow } from '../src/thumbnails/virtual.ts';
import { LOCAL_PROJECTS } from './support.ts';
import { goldBlocks } from './thumbnail-blocks-support.ts';

const temps: string[] = [];
afterAll(() => {
  for (const t of temps) rmSync(t, { recursive: true, force: true });
});

const has = (game: string): boolean => existsSync(join(LOCAL_PROJECTS, game, 'project.json'));
const GAMES = ['subteste', 'salve', 'jantar'] as const;

/** Cópia (só os JSON) do projeto real numa pasta temporária, aberta como documento do editor. */
function realDoc(game: string): EditorDoc {
  const dir = mkdtempSync(join(tmpdir(), `vnbobo-v09-${game}-`));
  temps.push(dir);
  cpSync(join(LOCAL_PROJECTS, game, 'project.json'), join(dir, 'project.json'));
  cpSync(join(LOCAL_PROJECTS, game, 'chapters'), join(dir, 'chapters'), { recursive: true });
  const project = JSON.parse(readFileSync(join(dir, 'project.json'), 'utf8')) as Project;
  const files = project.chapters.flatMap((c) =>
    c.sections.map((s) => JSON.parse(readFileSync(join(dir, s.file), 'utf8')) as SectionFile),
  );
  return createDoc(project, files);
}

const M = (doc: EditorDoc) => rowMetrics(176, doc.project.stage);

describe.each(GAMES)('%s como está (sem F5)', (game) => {
  it.skipIf(!has(game))('0 bloco, 0 selo, as mesmas linhas da faixa', { timeout: 120_000 }, () => {
    const doc = realDoc(game);
    expect(hasLinkedSlides(doc)).toBe(false);
    const index = blocksOf(doc);
    expect(index.blocks).toHaveLength(0);
    const ids = orderedSlideIds(doc.project);
    expect(ids.every((id) => linkBadge(doc, id) === null)).toBe(true);
    const rows = buildRows(doc.project, new Set(), M(doc));
    expect(collapseRows(rows, index, new Set(ids), M(doc))).toBe(rows);
  });
});

describe('compactados (a proposta da V07a aplicada — o que a V07 grava)', () => {
  it.skipIf(!has('subteste'))(
    'SUB ep1 compactado: ≤ 100 blocos; a faixa do ep1 recolhida',
    { timeout: 300_000 },
    () => {
      const doc = realDoc('subteste');
      const ep1 = doc.project.chapters.find((c) => c.id === 'ep1')!;
      const sections = ep1.sections.map((s) => ({ chapter: ep1.id, section: s.id }));
      const t0 = performance.now();
      const compact = applyProposal(doc, detectCompaction(doc, { sections }));
      const detectMs = performance.now() - t0;
      const t1 = performance.now();
      const index = blocksOf(compact);
      const blocksMs = performance.now() - t1;
      const inEp1 = index.blocks.filter((b) => b.chapter === 'ep1');
      const slides = ep1.sections.reduce((n, s) => n + s.slides.length, 0);
      const linked = orderedSlideIds(compact.project).filter((id) => compact.slides[id]?.inherits).length;
      const covered = inEp1.reduce((n, b) => n + b.slides.length, 0);
      // a faixa do ep1 (os outros capítulos com as seções recolhidas) com todos os blocos recolhidos
      const others = compact.project.chapters
        .filter((c) => c.id !== 'ep1')
        .flatMap((c) => c.sections.map((s) => `${c.id}/${s.id}`));
      const rows = buildRows(compact.project, new Set(others), M(compact));
      const folded = collapseRows(rows, index, new Set(index.blocks.map((b) => b.key)), M(compact));
      const slideRows = (list: readonly ThumbRow[]) =>
        list.filter((r) => r.kind === 'slide' && r.chapter === 'ep1').length;
      const lines = inEp1.reduce((n, b) => n + blockLines(compact, b), 0);
      // o gabarito independente (regra do plano + a junção da compactação), a regra pura e a "conversa"
      const inChapter = (g: { slides: string[] }) =>
        compact.slides[g.slides[0]!] && ep1.sections.some((x) => x.slides.includes(g.slides[0]!));
      const gold = goldBlocks(compact).filter(inChapter);
      const family = goldBlocks(compact, 'never').filter(inChapter).length;
      const talk = goldBlocks(compact, 'always').filter(inChapter).length;
      expect(inEp1.map((b) => b.slides)).toEqual(gold.map((g) => g.slides));
      console.log(
        `V09 SUB ep1 compactado: ${inEp1.length} blocos (= gabarito) — pela regra pura do plano ${family}, pela "conversa" ${talk}; ${inEp1.filter((b) => b.scenes.length > 1).length} blocos com a junção da compactação`,
      );
      // depois de uma edição (slides novos): de novo, com o resolvedor quente
      const one = inEp1[0]!.slides[1]!;
      const edited: EditorDoc = {
        ...compact,
        slides: { ...compact.slides, [one]: { ...compact.slides[one]!, notes: 'x' } },
      };
      const t2 = performance.now();
      expect(blocksOf(edited).blocks.length).toBe(index.blocks.length);
      const warmMs = performance.now() - t2;
      console.log(`V09 SUB ep1 compactado: blocksOf depois de editar uma fala ${warmMs.toFixed(1)} ms`);
      console.log(
        `V09 SUB ep1 compactado: ${slides} slides, ${linked} vinculados, ${inEp1.length} blocos com ${covered} slides (${lines} falas; maior ${Math.max(...inEp1.map((b) => b.slides.length))}); ` +
          `faixa do ep1 ${slideRows(rows)} → ${slideRows(folded) + inEp1.length} linhas com tudo recolhido; ` +
          `detecção+aplicar ${Math.round(detectMs)} ms, blocksOf ${blocksMs.toFixed(1)} ms`,
      );
      expect(slides).toBe(1071);
      expect(inEp1.length).toBeGreaterThan(0);
      expect(inEp1.length).toBeLessThanOrEqual(100);
      // as falas compactadas estão nos blocos (a análise mediu ~660 falas no ep1)
      expect(covered).toBeGreaterThan(500);
      expect(slideRows(folded) + inEp1.length).toBeLessThan(slides / 2);
    },
  );

  it.each(GAMES)('%s compactado inteiro: blocos por capítulo (registro) e o custo', { timeout: 300_000 }, (game) => {
    if (!has(game)) return;
    const doc = realDoc(game);
    const compact = applyProposal(doc, detectCompaction(doc));
    const t0 = performance.now();
    const index = blocksOf(compact);
    const ms = performance.now() - t0;
    const per = compact.project.chapters.map((c) => {
      const list = index.blocks.filter((b) => b.chapter === c.id);
      const n = c.sections.reduce((k, s) => k + s.slides.length, 0);
      return `${c.id}: ${n} slides → ${list.length} blocos (${list.reduce((k, b) => k + b.slides.length, 0)} slides neles)`;
    });
    console.log(`V09 ${game} compactado: ${per.join('; ')}; blocksOf ${ms.toFixed(1)} ms`);
    expect(index.blocks.length).toBeGreaterThan(0);
    expect(ms).toBeLessThan(500);
  });
});
