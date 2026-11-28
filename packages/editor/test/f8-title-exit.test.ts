/**
 * F8.04 — a FRASE do editor sobre o fim do capítulo (`chapterExitOf`/`chapterExitLabel`, que usam o
 * `endShowDestination` do runtime) nos 8 casos SEM `returnTo` da regra normativa (F8_DESENHO §1 "Fim do capítulo"):
 * {capítulo de `project.start`, outro} × {`'title'`, `'start'`, ausente com `import`, ausente sem `import`}. Sem
 * `import`, qualquer fim sem `returnTo` vai à tela de título; com `import`, a regra de sempre. Projeto do modelo
 * (sintético) com um 2º capítulo.
 */
import type { Project, SlideId } from '@vnbobo/format';
import { describe, expect, it } from 'vitest';
import { novelaVisualVn } from '../templates/projects.ts';
import { runCommand, type CommandContext } from '../src/doc/command.ts';
import { chapterExitLabel, chapterExitOf } from '../src/doc/commands/chapter-flow.ts';
import { addChapter } from '../src/doc/commands/sections.ts';
import { createDoc, sectionFiles, type EditorDoc } from '../src/doc/model.ts';
import { EMPTY_SELECTION } from '../src/doc/selection.ts';
import { seqUlid } from './support.ts';

const ulid = seqUlid(1_960_000_000_000);
const cmdCtx = (slide: SlideId | null = null): CommandContext => ({
  selection: slide ? { slide, slides: [slide], objects: [] } : EMPTY_SELECTION,
  newUlid: ulid,
  now: 0,
});

type Rule = 'title' | 'start' | 'absent+import' | 'absent';

function docWith(rule: Rule): { doc: EditorDoc; first: string; other: string } {
  const { project, sections } = novelaVisualVn();
  let doc = createDoc(project, sections);
  const first = doc.project.chapters[0]?.id as string;
  const lastSlide = doc.project.chapters[0]?.sections.at(-1)?.slides.at(-1) ?? null;
  doc = runCommand(doc, addChapter, { title: 'Outro', linkPrevious: true }, cmdCtx(lastSlide)).doc;
  const other = doc.project.chapters.find((c) => c.title === 'Outro')?.id as string;
  const p: Project = { ...doc.project, player: { ...doc.project.player } };
  if (rule === 'title' || rule === 'start') p.player.lastChapterEnd = rule;
  if (rule === 'absent+import') p.import = { source: 'sintetico.pptm' } as unknown as NonNullable<Project['import']>;
  return { doc: createDoc(p, sectionFiles(doc)), first, other };
}

describe('F8.04 — a frase do editor nos 8 casos sem returnTo', () => {
  const rules: Rule[] = ['title', 'start', 'absent+import', 'absent'];
  const cases = rules.flatMap((rule) => [
    { rule, which: 'start' as const },
    { rule, which: 'other' as const },
  ]);

  it('são 8 casos', () => expect(cases).toHaveLength(8));

  it.each(cases)('regra $rule, capítulo $which', ({ rule, which }) => {
    const { doc, first, other } = docWith(rule);
    expect(doc.project.chapters.find((c) => c.id === first)?.sections[0]?.slides).toContain(doc.project.start);
    const exit = chapterExitOf(doc, which === 'start' ? first : other);
    const toStart = which === 'other' && (rule === 'start' || rule === 'absent+import');
    if (toStart) {
      expect(exit).toEqual({ kind: 'start', slide: doc.project.start });
      expect(chapterExitLabel(doc, exit)).toMatch(/^Voltar ao começo do jogo \(slide 1/);
    } else {
      expect(exit).toEqual({ kind: 'title' });
      expect(chapterExitLabel(doc, exit)).toBe('Voltar à tela de título');
    }
  });
});
