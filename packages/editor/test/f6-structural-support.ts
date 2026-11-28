/**
 * Apoio do `f6-structural.test.ts`: a cópia PUBLICADA (`neutralizeDanglingRefs` do Publicar) de um documento com
 * referências de capítulo penduradas (sintético).
 */
import { serializeDocument, type Project } from '@vnbobo/format';
import { sectionFiles, type EditorDoc } from '../src/doc/model.ts';
import { describeNeutralized, neutralizeDanglingRefs, type NeutralizedRef } from '../src/publish/sanitize.ts';

export function publishSnapshotOf(
  doc: EditorDoc,
  edit: (p: Project) => void,
): { project: unknown; items: readonly NeutralizedRef[]; described: string[] } {
  const project = JSON.parse(serializeDocument(doc.project)) as Project;
  edit(project);
  const sections = sectionFiles(doc).map((f) => ({
    file: `chapters/${f.chapter}/${f.section}.json`,
    data: JSON.parse(serializeDocument(f)) as unknown,
  }));
  const r = neutralizeDanglingRefs(project, sections);
  return { project: r.project, items: r.items, described: r.items.map(describeNeutralized) };
}
