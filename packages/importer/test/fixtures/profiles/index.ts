/**
 * Perfis dos TESTES (PLANO_F7 L1): os perfis dos jogos do autor (`subteste`, `salve`) saem do repositório para
 * `local/profiles/<jogo>.json` (privado) — o repositório fica só com o `generic` embutido e com estes perfis
 * SINTÉTICOS, de nomes inventados, que exercitam os MESMOS mecanismos das regras (números de slide no nome, `advance`,
 * `handler`, `textRoles`, `moduleControlled`, desafios, escolhas em ordem visual, parâmetros do passo de projeto).
 *
 * - `loadSyntheticProfile('serie' | 'aventura')`: os sintéticos (validados).
 * - `loadProfile(spec, catalogDir?)`: o carregamento POR CAMINHO, com a MESMA regra do `resolveImportProfile` da CLI —
 *   id embutido (`generic`) → embutido; caminho (`profiles/subteste.json`, como o catálogo dirá, relativo à pasta do
 *   catálogo = `local/`) ou absoluto → o arquivo; e, na transição, o id de um jogo (`subteste`) que não é mais
 *   embutido → `local/profiles/<id>.json`.
 * - `hasProfile(spec)`: para `it.skipIf(!hasProfile('subteste'))` — sem `local/` (repositório público, CI) os casos
 *   dos perfis REAIS pulam; os sintéticos e o `generic` sempre rodam.
 *
 * Nada aqui grava nem copia o perfil de um jogo: só LÊ `local/profiles`.
 */
import { existsSync, readFileSync } from 'node:fs';
import { isAbsolute, resolve } from 'node:path';
import { assertValidProfile, type MacroRuleProfile } from '@vnbobo/format';
import { BUILTIN_PROFILES, loadBuiltinProfile, type BuiltinProfileId } from '../../../src/profiles/index.ts';
import aventura from './aventura.json' with { type: 'json' };
import serie from './serie.json' with { type: 'json' };

/** Perfis sintéticos (nomes inventados; nada dos jogos). */
export const SYNTHETIC_PROFILES = { serie, aventura } as const;
export type SyntheticProfileId = keyof typeof SYNTHETIC_PROFILES;

/** Carrega e valida um perfil sintético (cópia: o teste pode alterar à vontade). */
export function loadSyntheticProfile(id: SyntheticProfileId): MacroRuleProfile {
  return assertValidProfile(structuredClone(SYNTHETIC_PROFILES[id]));
}

/** Raiz do repositório (este arquivo: `packages/importer/test/fixtures/profiles/`). */
export const REPO_ROOT = resolve(import.meta.dirname, '..', '..', '..', '..', '..');
/** `local/` (privado; ausente no repositório público): a pasta do catálogo `games.json`. */
export const LOCAL_DIR = resolve(REPO_ROOT, 'local');
/** Os perfis dos jogos, FORA do repositório. */
export const LOCAL_PROFILES_DIR = resolve(LOCAL_DIR, 'profiles');

/** Perfis dos jogos do autor (os que saem do repositório). */
export const GAME_PROFILE_IDS = ['subteste', 'salve'] as const;
export type GameProfileId = (typeof GAME_PROFILE_IDS)[number];

const isBuiltin = (spec: string): boolean => Object.hasOwn(BUILTIN_PROFILES, spec);
/** Um id "nu" (sem barra nem `.json`): nome de perfil, não caminho. */
const isBareId = (spec: string): boolean => /^[a-z0-9][a-z0-9-]*$/i.test(spec);

/**
 * Arquivo do perfil, ou `null` para um embutido. `catalogDir` = pasta do catálogo (padrão `local/`): o catálogo diz
 * `"profile": "profiles/<jogo>.json"`, relativo a ela (como o `resolveImportProfile` da CLI).
 */
export function profileFile(spec: string, catalogDir: string = LOCAL_DIR): string | null {
  if (isBuiltin(spec)) return null;
  if (isBareId(spec)) return resolve(catalogDir, 'profiles', `${spec}.json`);
  return isAbsolute(spec) ? spec : resolve(catalogDir, spec);
}

/** O perfil existe nesta máquina (embutido, ou o arquivo existe)? */
export function hasProfile(spec: string, catalogDir: string = LOCAL_DIR): boolean {
  const file = profileFile(spec, catalogDir);
  return file === null || existsSync(file);
}

/** Lê e valida um perfil de arquivo (lança com o caminho se não existir ou for inválido). */
export function loadProfileFile(file: string): MacroRuleProfile {
  if (!existsSync(file)) throw new Error(`perfil ${file} não existe (os perfis dos jogos ficam em local/profiles)`);
  let json: unknown;
  try {
    json = JSON.parse(readFileSync(file, 'utf8'));
  } catch (e) {
    throw new Error(`perfil ${file}: JSON inválido (${(e as Error).message})`, { cause: e });
  }
  return assertValidProfile(json);
}

/** Carrega um perfil por id embutido, por caminho ou pelo id de um jogo (`local/profiles/<id>.json`). */
export function loadProfile(spec: string, catalogDir: string = LOCAL_DIR): MacroRuleProfile {
  const file = profileFile(spec, catalogDir);
  return file === null ? loadBuiltinProfile(spec as BuiltinProfileId) : loadProfileFile(file);
}
