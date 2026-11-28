/**
 * Migrações de formato (projeto/seções, saves e perfil do jogador).
 *
 * REGRAS
 * - Toda mudança INCOMPATÍVEL no formato do projeto: `FORMAT_ID` vira `novelo/N+1` e entra uma
 *   `BundleMigration` { from: N, to: N+1 } aqui. Campos novos OPCIONAIS não exigem versão nova.
 * - Toda mudança no save: `SAVE_FORMAT_VERSION` + 1 e uma `SaveMigration`.
 * - Toda mudança no perfil do jogador: `PROFILE_FORMAT_VERSION` + 1 e uma `SaveMigration`
 *   em `PROFILE_MIGRATIONS` (mesma forma).
 * - Migrações são funções puras sobre JSON (sem acesso a disco), cada uma com teste.
 * - Nunca apague uma migração antiga: um save de 2026 precisa abrir em 2030.
 * - Mudança de CONTEÚDO do jogo (slide apagado, carta renomeada) não é migração: é
 *   `Project.redirects`/`VariableDef.aliases`/`Project.saveFixups` (runtime `restoreSave`).
 */
import { FORMAT_VERSION, PROFILE_FORMAT_VERSION, SAVE_FORMAT_VERSION } from '../constants.ts';
import { FormatError } from '../errors.ts';
import type { JsonObject } from '../types/common.ts';

export interface BundleMigration {
  from: number;
  to: number;
  description: string;
  /** Transforma `project.json`. */
  project?(doc: JsonObject): JsonObject;
  /** Transforma cada arquivo de seção. */
  section?(doc: JsonObject): JsonObject;
}

export interface SaveMigration {
  from: number;
  to: number;
  description: string;
  up(doc: JsonObject): JsonObject;
}

/** Migrações do projeto. v1 é a primeira versão: ainda vazio. */
export const PROJECT_MIGRATIONS: readonly BundleMigration[] = [];

/** Migrações de save. v1 é a primeira versão: ainda vazio. */
export const SAVE_MIGRATIONS: readonly SaveMigration[] = [];

/** Migrações do perfil do jogador (`PlayerProfile`). v1 é a primeira versão: ainda vazio. */
export const PROFILE_MIGRATIONS: readonly SaveMigration[] = [];

function isObject(v: unknown): v is JsonObject {
  return typeof v === 'object' && v !== null && !Array.isArray(v);
}

/** Lê a versão de `format: "novelo/N"`. */
export function formatVersionOf(json: unknown): number {
  if (!isObject(json) || typeof json['format'] !== 'string') throw new FormatError('Sem campo "format"');
  const m = /^novelo\/(\d+)$/.exec(json['format']);
  if (!m) throw new FormatError(`Formato desconhecido: ${json['format']}`);
  return Number(m[1]);
}

/** Encontra a cadeia de migrações de `from` até `to` (lança se houver buraco). */
export function migrationChain<M extends { from: number; to: number }>(
  registry: readonly M[],
  from: number,
  to: number,
): M[] {
  const chain: M[] = [];
  let v = from;
  while (v < to) {
    const step = registry.find((m) => m.from === v);
    if (!step || step.to <= v) throw new FormatError(`Sem migração a partir da versão ${v}`);
    chain.push(step);
    v = step.to;
  }
  if (v !== to) throw new FormatError(`Cadeia de migração passou da versão alvo ${to}`);
  return chain;
}

export interface MigratedBundle {
  project: JsonObject;
  sections: JsonObject[];
  from: number;
  applied: string[];
}

/**
 * Migra `project.json` + seções até `FORMAT_VERSION` (ou `target`). Não valida: valide
 * o resultado com `validateProject`/`validateSectionFile` depois.
 */
export function migrateBundle(
  project: unknown,
  sections: readonly unknown[],
  registry: readonly BundleMigration[] = PROJECT_MIGRATIONS,
  target: number = FORMAT_VERSION,
): MigratedBundle {
  const from = formatVersionOf(project);
  if (from > target)
    throw new FormatError(`Projeto na versão ${from}, mais nova que a suportada (${target}). Atualize a engine.`);
  let p = structuredCloneJson(project as JsonObject);
  let ss = sections.map((s) => {
    if (!isObject(s)) throw new FormatError('Arquivo de seção não é objeto');
    return structuredCloneJson(s);
  });
  const applied: string[] = [];
  for (const m of migrationChain(registry, from, target)) {
    if (m.project) p = m.project(p);
    if (m.section) ss = ss.map((s) => (m.section as (d: JsonObject) => JsonObject)(s));
    p['format'] = `novelo/${m.to}`;
    ss = ss.map((s) => ({ ...s, format: `novelo/${m.to}` }));
    applied.push(`${m.from}→${m.to}: ${m.description}`);
  }
  return { project: p, sections: ss, from, applied };
}

export interface MigratedSave {
  save: JsonObject;
  from: number;
  applied: string[];
}

/** Migra um save até `SAVE_FORMAT_VERSION`. */
export function migrateSave(
  json: unknown,
  registry: readonly SaveMigration[] = SAVE_MIGRATIONS,
  target: number = SAVE_FORMAT_VERSION,
): MigratedSave {
  if (!isObject(json) || typeof json['formatVersion'] !== 'number') throw new FormatError('Save sem "formatVersion"');
  const from = json['formatVersion'];
  if (from > target) throw new FormatError(`Save na versão ${from}, mais nova que a suportada (${target})`);
  let s = structuredCloneJson(json);
  const applied: string[] = [];
  for (const m of migrationChain(registry, from, target)) {
    s = m.up(s);
    s['formatVersion'] = m.to;
    applied.push(`${m.from}→${m.to}: ${m.description}`);
  }
  return { save: s, from, applied };
}

/** Migra um perfil do jogador até `PROFILE_FORMAT_VERSION` (mesma mecânica dos saves). */
export function migratePlayerProfile(
  json: unknown,
  registry: readonly SaveMigration[] = PROFILE_MIGRATIONS,
  target: number = PROFILE_FORMAT_VERSION,
): MigratedSave {
  return migrateSave(json, registry, target);
}

function structuredCloneJson<T>(v: T): T {
  return JSON.parse(JSON.stringify(v)) as T;
}
