/**
 * Apoio para testes com os PROJETOS IMPORTADOS (`local/projects/<id>/`, privado — só na máquina do
 * Erick). Dono: arquiteto dos minigames. Use com `it.skipIf(!hasLocalProject('subteste'))`; nada daqui
 * vai para fixture, snapshot ou comentário (CLAUDE.md #2/#3). Somente leitura: outros agentes
 * reimportam `local/projects` a qualquer momento — leia, não guarde caminhos/IDs como constantes de
 * conteúdo.
 */
import { existsSync, readFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import type { JsonValue, ModuleDecl, Project, SectionFile, Slide } from '@vnbobo/format';

export const REPO_ROOT = resolve(import.meta.dirname, '..', '..', '..', '..');
export const LOCAL_PROJECTS = join(REPO_ROOT, 'local', 'projects');

export function hasLocalProject(id: string): boolean {
  return existsSync(join(LOCAL_PROJECTS, id, 'project.json'));
}

export function readLocalProject(id: string): Project {
  return JSON.parse(readFileSync(join(LOCAL_PROJECTS, id, 'project.json'), 'utf8')) as Project;
}

/**
 * Slide por ID (`ep1.s726`) ou pela POSIÇÃO 1-based no capítulo contando ocultos (a numeração do
 * .pptm, a do VBA e dos relatórios: `readLocalSlide('subteste', 'ep1', 470)`).
 */
export function readLocalSlide(projectId: string, chapterId: string, posOrId: number | string): Slide {
  const p = readLocalProject(projectId);
  const ch = p.chapters.find((c) => c.id === chapterId);
  if (!ch) throw new Error(`capítulo ${chapterId} não existe em ${projectId}`);
  const all = ch.sections.flatMap((s) => s.slides.map((id) => ({ id, file: s.file })));
  const ent = typeof posOrId === 'number' ? all[posOrId - 1] : all.find((e) => e.id === posOrId);
  if (!ent) throw new Error(`slide ${String(posOrId)} não existe em ${projectId}/${chapterId}`);
  const sec = JSON.parse(readFileSync(join(LOCAL_PROJECTS, projectId, ent.file), 'utf8')) as SectionFile;
  const slide = sec.slides.find((s) => s.id === ent.id);
  if (!slide) throw new Error(`slide ${ent.id} fora do arquivo ${ent.file}`);
  return slide;
}

/** Tabela de dados (`data/<id>.json`). */
export function readLocalTable(projectId: string, tableId: string): JsonValue {
  const p = readLocalProject(projectId);
  const t = p.tables.find((x) => x.id === tableId);
  if (!t) throw new Error(`tabela ${tableId} não existe em ${projectId}`);
  return JSON.parse(readFileSync(join(LOCAL_PROJECTS, projectId, t.file), 'utf8')) as JsonValue;
}

/** Todas as tabelas do projeto (para `startFakeModule({ tables })`). */
export function readLocalTables(projectId: string): Record<string, JsonValue> {
  const out: Record<string, JsonValue> = {};
  for (const t of readLocalProject(projectId).tables) out[t.id] = readLocalTable(projectId, t.id);
  return out;
}

/** Declaração do módulo no projeto (o `config` que o jogo vai passar). */
export function localModuleDecl(projectId: string, moduleId: string): ModuleDecl | undefined {
  return readLocalProject(projectId).modules?.find((m) => m.id === moduleId);
}

/** Variáveis iniciais do projeto (`initial`), para o `vars` do falso. */
export function localInitialVars(projectId: string): Record<string, JsonValue> {
  const out: Record<string, JsonValue> = {};
  for (const v of readLocalProject(projectId).variables) out[v.name] = v.initial;
  return out;
}
