/**
 * Apoio dos testes da L06 (lógica sem código): a fixture SINTÉTICA `logic` do formato (placar no HUD, inventário com
 * tabela de itens, QTE, hub com "Só deixar avançar quando…", slide com "Mostrar na sequência só quando…", regra do
 * capítulo, minigame de script — nada dos jogos, CLAUDE.md #3) como documento do editor, e a conferência do que seria
 * GRAVADO depois de cada comando (PLANO_F6 regra 6): `validateProject` + `validateSectionFile(…, ENGINE_ACCEPT)` +
 * `checkProjectIntegrity` e o verificador sem ERRO novo.
 */
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import {
  checkProjectIntegrity,
  ENGINE_ACCEPT,
  validateProject,
  validateSectionFile,
  type JsonValue,
  type Project,
  type SectionFile,
} from '@vnbobo/format';
import { verifyProject } from '@vnbobo/verify';
import { createDoc, hydrateData, sectionFiles, type EditorDoc } from '../src/doc/model.ts';
import { createEditorStore, type EditorStore } from '../src/doc/store.ts';
import { REPO_ROOT, fakeClock, seqUlid } from './support.ts';

export const LOGIC_DIR = join(REPO_ROOT, 'packages', 'format', 'fixtures', 'logic');

/** A fixture `logic` (projeto + seções). */
export function logicFiles(): { project: Project; sections: SectionFile[]; tables: Record<string, JsonValue> } {
  const project = JSON.parse(readFileSync(join(LOGIC_DIR, 'project.json'), 'utf8')) as Project;
  const sections = project.chapters.flatMap((c) =>
    c.sections.map((s) => JSON.parse(readFileSync(join(LOGIC_DIR, s.file), 'utf8')) as SectionFile),
  );
  const tables: Record<string, JsonValue> = {};
  for (const t of project.tables) tables[t.id] = JSON.parse(readFileSync(join(LOGIC_DIR, t.file), 'utf8')) as JsonValue;
  return { project, sections, tables };
}

/** O documento da fixture `logic` com as seções carregadas (e as tabelas, se `tables`). */
export function logicDoc(opts: { tables?: boolean } = {}): EditorDoc {
  const f = logicFiles();
  const doc = createDoc(f.project, f.sections);
  return opts.tables ? hydrateData(doc, f.tables) : doc;
}

/** Store com a fixture `logic` aberta (ULID e relógio determinísticos). */
export function logicStore(opts: { tables?: boolean } = {}): EditorStore {
  const clock = fakeClock();
  const store = createEditorStore({ now: clock.now, newUlid: seqUlid() });
  store.getState().open(logicDoc(opts), 'logic');
  return store;
}

/** Erros de validação (com a guarda da F6 aceita) e de integridade do que seria gravado. */
export function savedProblems(doc: EditorDoc): string[] {
  const out: string[] = [];
  const pr = validateProject(doc.project, ENGINE_ACCEPT);
  if (!pr.ok) out.push(...pr.errors.map((e) => `project ${e.path}: ${e.message}`));
  const files = sectionFiles(doc);
  for (const f of files) {
    const r = validateSectionFile(f, ENGINE_ACCEPT);
    if (!r.ok) out.push(...r.errors.map((e) => `${f.chapter}/${f.section} ${e.path}: ${e.message}`));
  }
  for (const i of checkProjectIntegrity(doc.project, files, { danglingSeverity: 'warning' }))
    if (i.severity === 'error') out.push(`integridade ${i.path}: ${i.message}`);
  return out;
}

/**
 * Códigos de ERRO do verificador (`null` se o verificador lançar — a L03 mexe nele em paralelo; quem chama compara
 * antes × depois).
 */
export function verifierErrors(doc: EditorDoc): string[] | null {
  try {
    return verifyProject(doc.project, sectionFiles(doc))
      .issues.filter((i) => i.severity === 'error')
      .map((i) => `${i.code} ${i.slideId ?? ''} ${i.objectId ?? ''}`)
      .sort();
  } catch {
    return null;
  }
}

export { seqUlid };
