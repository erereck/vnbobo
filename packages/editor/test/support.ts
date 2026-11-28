/**
 * Apoio dos testes do editor: a fixture SINTÉTICA `minimal` do formato (nunca conteúdo real dos
 * jogos — CLAUDE.md #3), ULIDs determinísticos e relógio falso.
 */
import { readFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { newUlid, type Project, type SectionFile } from '@vnbobo/format';
import { createDoc, type EditorDoc } from '../src/doc/model.ts';
import { createEditorStore, type EditorStore } from '../src/doc/store.ts';
import { createMemorySource } from '../src/io/memory-source.ts';

export const REPO_ROOT = resolve(import.meta.dirname, '..', '..', '..');
export const FIXTURE_DIR = join(REPO_ROOT, 'packages', 'format', 'fixtures', 'minimal');
export const LOCAL_PROJECTS = process.env['VNBOBO_PROJECTS_DIR'] ?? join(REPO_ROOT, 'local', 'projects');

/** Arquivos de texto da fixture `minimal` (caminho relativo → conteúdo). */
export function fixtureFiles(): Record<string, string> {
  const project = readFileSync(join(FIXTURE_DIR, 'project.json'), 'utf8');
  const files: Record<string, string> = { 'project.json': project };
  const p = JSON.parse(project) as Project;
  for (const c of p.chapters)
    for (const s of c.sections) files[s.file] = readFileSync(join(FIXTURE_DIR, s.file), 'utf8');
  return files;
}

export function fixtureProject(): { project: Project; sections: SectionFile[] } {
  const files = fixtureFiles();
  const project = JSON.parse(files['project.json'] as string) as Project;
  const sections = project.chapters.flatMap((c) =>
    c.sections.map((s) => JSON.parse(files[s.file] as string) as SectionFile),
  );
  return { project, sections };
}

/** Documento da fixture com todas as seções carregadas. */
export function fixtureDoc(): EditorDoc {
  const { project, sections } = fixtureProject();
  return createDoc(project, sections);
}

export function fixtureSource() {
  return createMemorySource({ key: 'minimal', label: 'minimal (teste)', files: fixtureFiles() });
}

/** ULIDs válidos e determinísticos (tempo e bytes crescentes). */
export function seqUlid(t0 = 1_760_000_000_000): () => string {
  let i = 0;
  return () => {
    i++;
    return newUlid(t0 + i, (n) => new Uint8Array(n).map((_, k) => (i * 7 + k) & 0xff));
  };
}

export function fakeClock(start = 1_000_000): { now: () => number; advance: (ms: number) => void } {
  let t = start;
  return { now: () => t, advance: (ms) => (t += ms) };
}

/** Store com a fixture aberta, ULID e relógio determinísticos. */
export function fixtureStore(): { store: EditorStore; clock: ReturnType<typeof fakeClock> } {
  const clock = fakeClock();
  const store = createEditorStore({ now: clock.now, newUlid: seqUlid() });
  store.getState().open(fixtureDoc(), 'minimal');
  return { store, clock };
}
