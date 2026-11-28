/**
 * A marca do gerador (`.vnbobo-roteiro.json` na pasta do PROJETO — F8_DESENHO §3.1, §3.6–§3.8; ROTEIRO.md §11.2–§11.3):
 * versão do gerador, ID do roteiro, SHA-256 de cada arquivo gravado (base do "em migração" e do escopo), o SHA-256 dos
 * patches no momento da geração e os assets VINCULADOS com o SHA-256 (`checkLinkedAssets`, chamado pelo `build` e pelo
 * `verify` — gancho do arquiteto de plantão) e os IDs de slide/objeto por arquivo de seção (`estrutura`, a guarda de
 * estrutura — `structure.ts`). Sem data: a mesma geração dá os mesmos bytes. Dono: F8.03a.
 */
import { createHash } from 'node:crypto';
import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { SCREENPLAY_GENERATOR } from '@vnbobo/screenplay';
import { CliError } from '../config.ts';
import { fileSha256, type ShaCache } from './assets.ts';
import { readPatchStatuses, type GeneratedPatchStatus } from './patch-status.ts';
import {
  diskIds,
  encodeStructure,
  readStructure,
  structureChanges,
  structureError,
  type StructureIds,
  type StructureMark,
} from './structure.ts';

export const MARK_FILE = '.vnbobo-roteiro.json';
export const MARK_FORMAT = 'vnbobo-roteiro/1';
export const EDITOR_META = 'editor.json';
export const EDITOR_PATCHES = 'patches/editor.json';

export interface GeneratorMark {
  readonly formato: typeof MARK_FORMAT;
  readonly gerador: { readonly nome: string; readonly versao: number; readonly sintaxe: string };
  /** ID do roteiro (o `projeto.id`): a marca de OUTRO roteiro recusa o escopo e a regravação sem `--force`. */
  readonly roteiro: string;
  /** Arquivo gravado (relativo ao projeto, com `/`) → SHA-256. */
  readonly arquivos: Readonly<Record<string, string>>;
  /** SHA-256 dos `patches/*.json` na geração (`null` = nenhum). */
  readonly patches: string | null;
  /**
   * PE24: situação de cada patch OBRIGATÓRIO (fora `patches/editor.json`) nesta geração, com o SHA-256 do patch — a
   * conferência de publicação de um projeto gerado (`patch-status.ts`). Ausente = nenhum patch obrigatório (ou marca
   * anterior ao PE24).
   */
  readonly situacaoPatches?: readonly GeneratedPatchStatus[];
  /** Assets vinculados (link físico com a origem) → SHA-256. */
  readonly vinculados: Readonly<Record<string, string>>;
  /**
   * IDs de slide e de objeto gravados, por arquivo de seção (a guarda de estrutura — `structure.ts`). Ausente numa
   * marca antiga: a conferência de estrutura é pulada uma vez e a próxima gravação a escreve.
   */
  readonly estrutura?: StructureMark;
}

export function newMark(
  roteiro: string,
  arquivos: Record<string, string>,
  patches: string | null,
  vinculados: Record<string, string>,
  estrutura?: ReadonlyMap<string, StructureIds>,
  situacaoPatches: readonly GeneratedPatchStatus[] = [],
): GeneratorMark {
  const sort = (r: Record<string, string>): Record<string, string> =>
    Object.fromEntries(Object.entries(r).sort((a, b) => (a[0] < b[0] ? -1 : 1)));
  return {
    formato: MARK_FORMAT,
    gerador: {
      nome: SCREENPLAY_GENERATOR.name,
      versao: SCREENPLAY_GENERATOR.version,
      sintaxe: SCREENPLAY_GENERATOR.syntax,
    },
    roteiro,
    arquivos: sort(arquivos),
    patches,
    ...(situacaoPatches.length ? { situacaoPatches } : {}),
    vinculados: sort(vinculados),
    ...(estrutura ? { estrutura: encodeStructure(estrutura) } : {}),
  };
}

/** Lê a marca (`null` = não há; `'invalid'` = ilegível). */
export function readMark(projectDir: string): GeneratorMark | null | 'invalid' {
  const p = join(projectDir, MARK_FILE);
  if (!existsSync(p)) return null;
  try {
    const j = JSON.parse(readFileSync(p, 'utf8')) as Partial<GeneratorMark>;
    if (j.formato !== MARK_FORMAT || typeof j.roteiro !== 'string' || !j.arquivos || typeof j.arquivos !== 'object')
      return 'invalid';
    const { estrutura, situacaoPatches: _status, ...rest } = j as GeneratorMark;
    const ids = readStructure(estrutura);
    const status = readPatchStatuses(j);
    return {
      ...(rest as GeneratorMark),
      ...(status ? { situacaoPatches: status } : {}),
      vinculados: j.vinculados ?? {},
      patches: j.patches ?? null,
      ...(ids ? { estrutura: ids } : {}),
    };
  } catch {
    return 'invalid';
  }
}

/** Estado do editor na pasta (`editor.json`, EDITOR §8.4): `null` sem arquivo; ilegível = `owned` (na dúvida, não grava). */
export function editorState(projectDir: string): 'migrating' | 'owned' | null {
  const p = join(projectDir, EDITOR_META);
  if (!existsSync(p)) return null;
  try {
    return (JSON.parse(readFileSync(p, 'utf8')) as { state?: unknown }).state === 'migrating' ? 'migrating' : 'owned';
  } catch {
    return 'owned';
  }
}

/** SHA-256 conjunto dos `patches/*.json` (nome + bytes, em ordem); `null` sem nenhum. */
export function patchesDigest(projectDir: string, list: readonly string[]): string | null {
  if (!list.length) return null;
  const parts = list.map((f) => `${f}\u0000${fileSha256(join(projectDir, 'patches', f))}`);
  return createHash('sha256').update(parts.join('\n')).digest('hex');
}

export interface OverwriteCheck {
  readonly mark: GeneratorMark | null;
  /** Arquivos gravados pelo gerador que mudaram FORA dele e fora dos patches. */
  readonly changedOutside: readonly string[];
  /** Arquivos de seção cuja estrutura (IDs) foi conferida (os que mudaram desde a marca, com os patches mudados). */
  readonly structureChecked: number;
}

/**
 * Pode regravar a pasta? Recusa (sem `--force`): projeto do editor (`owned`), pasta com projeto que NÃO é do gerador,
 * marca de OUTRO roteiro, e arquivo gravado pelo gerador que mudou sem que os patches mudassem (alterado fora do
 * gerador e fora dos patches — ROTEIRO.md §11.3) e, quando os patches MUDARAM, slide/objeto incluído ou apagado fora
 * do gerador que a geração nova (`next`, já com os patches) não reproduz — a guarda de estrutura (`structure.ts`).
 * Sem `next` ou com marca antiga (sem `estrutura`): a guarda de estrutura é pulada (o comportamento de antes).
 */
export function checkOverwrite(
  projectDir: string,
  roteiro: string,
  patches: string | null,
  force: boolean,
  shas?: ShaCache,
  next?: ReadonlyMap<string, StructureIds>,
): OverwriteCheck {
  const mark = readMark(projectDir);
  const state = editorState(projectDir);
  const hasProject = existsSync(join(projectDir, 'project.json'));
  const fixes = ['rode com --force para regravar mesmo assim (o que foi mudado ali SE PERDE)'];
  if (state === 'owned' && !force)
    throw new CliError(
      'o projeto foi assumido pelo EDITOR (editor.json "owned", migração concluída): o gerador do roteiro não o regrava',
      ['continue no editor, ou gere em outra pasta (--dir)', ...fixes],
    );
  if (mark === 'invalid' && !force)
    throw new CliError(`${MARK_FILE} ilegível: não dá para saber o que o gerador gravou`, fixes);
  if (!mark && hasProject && !force)
    throw new CliError('a pasta já tem um projeto que NÃO foi gerado pelo roteiro (sem a marca .vnbobo-roteiro.json)', [
      'gere numa pasta nova ou vazia (--dir)',
      ...fixes,
    ]);
  const m = mark && mark !== 'invalid' ? mark : null;
  if (m && m.roteiro !== roteiro && !force)
    throw new CliError(`a pasta foi gerada por OUTRO roteiro ("${m.roteiro}"; este é "${roteiro}")`, [
      'confira o --dir',
      ...fixes,
    ]);
  const changedOutside: string[] = [];
  const differs = (file: string, sha: string): boolean =>
    shas
      ? shas.stat(file) === null || shas.sha(file).sha !== sha
      : !existsSync(join(projectDir, file)) || fileSha256(join(projectDir, file)) !== sha;
  let structureChecked = 0;
  if (m && m.patches !== patches && m.estrutura && next && !force) {
    // só os arquivos de seção que mudaram desde a marca (o resto tem exatamente os IDs dela)
    const files = Object.keys(m.estrutura).filter((f) => {
      const sha = m.arquivos[f];
      return sha === undefined || differs(f, sha);
    });
    structureChecked = files.length;
    const changes = structureChanges(files, m.estrutura, (f) => diskIds(projectDir, f), next);
    if (changes.length) throw structureError(changes);
  }
  if (m && m.patches === patches)
    for (const [file, sha] of Object.entries(m.arquivos)) {
      const p = join(projectDir, file);
      // um asset VINCULADO muda junto com a arte de origem (é o mesmo arquivo): quem o confere é o catálogo
      // (`checkSources`) e o `checkLinkedAssets` — não é "mudança fora do gerador"
      if (Object.hasOwn(m.vinculados, file) || !(shas ? shas.stat(file) : existsSync(p))) continue;
      if ((shas ? shas.sha(file).sha : fileSha256(p)) !== sha) changedOutside.push(file);
    }
  if (changedOutside.length && !force)
    throw new CliError(
      'arquivos do projeto mudaram FORA do gerador e fora dos patches (o editor grava as mudanças em patches/editor.json)',
      [
        ...changedOutside.slice(0, 10).map((f) => `mudou: ${f}`),
        ...(changedOutside.length > 10 ? [`… e mais ${changedOutside.length - 10}`] : []),
        ...fixes,
      ],
    );
  return { mark: m, changedOutside, structureChecked };
}

/**
 * Confere os assets VINCULADOS de um projeto gerado (`--vincular`): o link divide o MESMO arquivo com a arte de origem,
 * então uma edição no lugar da origem muda o projeto sem mudar o ID. `[]` = tudo certo (ou projeto sem marca/sem
 * vínculos). Gancho do `vnbobo build` e do `vnbobo verify` (arquiteto de plantão, F8_DESENHO §3.8).
 */
export function checkLinkedAssets(projectDir: string): string[] {
  const mark = readMark(projectDir);
  if (!mark || mark === 'invalid') return [];
  const problems: string[] = [];
  for (const [file, sha] of Object.entries(mark.vinculados)) {
    const p = join(projectDir, file);
    if (!existsSync(p)) problems.push(`${file}: o asset vinculado sumiu — regenere com vnbobo roteiro`);
    else if (fileSha256(p) !== sha) problems.push(`${file}: a arte de origem mudou: regenere com vnbobo roteiro`);
  }
  return problems;
}

/** `checkLinkedAssets` que LANÇA (`CliError`) — a forma do gancho nos comandos. */
export function assertLinkedAssets(projectDir: string): void {
  const problems = checkLinkedAssets(projectDir);
  if (problems.length)
    throw new CliError('a arte de origem de assets vinculados mudou (projeto gerado com --vincular)', problems);
}
