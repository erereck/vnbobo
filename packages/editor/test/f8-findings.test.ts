// @vitest-environment node
/**
 * F8.16 — o painel Verificar Jogo mostra cada grupo novo do verificador (título e ajuda próprios, frase do caso), a
 * partir do verificador de verdade (`verifyProject` → `findingsFrom` → `groupFindings`) nos projetos SINTÉTICOS de
 * `verify/test/f8-build.ts` (um por código novo).
 */
import { describe, expect, it } from 'vitest';
import { verifyProject, type VerifyCode } from '@vnbobo/verify';
import { FINDING_TEXT, findingsFrom, groupFindings, type Finding } from '../src/verify/findings.ts';
import type { Built } from '../../verify/test/build.ts';
import { f8Positives } from '../../verify/test/f8-build.ts';

const NEW: readonly VerifyCode[] = [
  'flow.inescapableLoop',
  'asset.distorted',
  'object.underDialogue',
  'vn.inheritsUnreached',
  'expr.passageOutside',
  'expr.exclusiveVisited',
  'content.intensity',
  'asset.branchOnly',
  'content.sensitive',
  'chapter.endsAtTitle',
];

function panel(b: Built): Finding[] {
  const r = verifyProject(b.project, b.sections, { scriptVars: { reads: [], writes: [] } });
  const ids = new Set(b.sections.flatMap((s) => s.slides.map((x) => x.id)));
  return findingsFrom(
    {
      issues: r.issues,
      integrity: [],
      chapters: [],
      slides: ids.size,
      missing: 0,
      ms: { build: 0, verify: 0, integrity: 0 },
    },
    (id) => ids.has(id),
    (id) => `Slide «${id}»`,
  );
}

describe('painel Verificar Jogo — os grupos novos da F8.16', () => {
  it('cada código novo vira um grupo com título e ajuda próprios e a frase do caso (não a geral)', () => {
    const positives = f8Positives();
    NEW.forEach((code, k) => {
      const groups = groupFindings(panel(positives[k] as Built));
      const g = groups.find((x) => x.code === code);
      expect(g, code).toBeDefined();
      expect(g?.title, code).toBe(FINDING_TEXT[code].title);
      expect(g?.help.length, code).toBeGreaterThan(40);
      for (const f of g?.items ?? []) {
        expect(f.message, code).not.toBe(`${FINDING_TEXT[code].title}.`);
        expect(f.message, code).toMatch(/^[A-ZÀ-Ú0-9].*\.$/);
      }
    });
  });

  it('os títulos novos não repetem os de outros códigos (o painel agrupa pelo título)', () => {
    const titles = Object.values(FINDING_TEXT).map((t) => t.title);
    for (const code of NEW)
      expect(
        titles.filter((t) => t === FINDING_TEXT[code].title),
        code,
      ).toHaveLength(1);
  });

  it('nível no painel: avisos e informações como no catálogo (o laço do PE10 é aviso)', () => {
    const loop = panel(f8Positives()[0] as Built).filter((f) => f.code === 'flow.inescapableLoop');
    expect(loop.map((f) => f.level)).toEqual(['warning']);
    const intensity = panel(f8Positives()[6] as Built).filter((f) => f.code === 'content.intensity');
    expect(intensity.map((f) => f.level)).toEqual(['info']);
  });
});
