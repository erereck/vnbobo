/**
 * Perfis de regras EMBUTIDOS (DADOS validados pelo formato): só o `generic` (o do JANTAR e dos jogos novos). Os
 * perfis dos jogos do autor (`subteste`, `salve`) moram FORA do repositório, em `local/profiles/<jogo>.json`, e chegam
 * por CAMINHO: o catálogo diz `"profile": "profiles/<jogo>.json"` (relativo a `local/`) e a CLI/o editor os leem com
 * `resolveImportProfile` (PLANO_F7 L1). Perfil novo de engine: um JSON aqui + entrada em `BUILTIN_PROFILES` + teste.
 */
import { assertValidProfile, type MacroRuleProfile } from '@vnbobo/format';
import generic from './generic.json' with { type: 'json' };

export const BUILTIN_PROFILES = { generic } as const;
export type BuiltinProfileId = keyof typeof BUILTIN_PROFILES;

/** Carrega e valida um perfil embutido (lança `FormatError` se o JSON estiver inválido). */
export function loadBuiltinProfile(id: BuiltinProfileId): MacroRuleProfile {
  return assertValidProfile(structuredClone(BUILTIN_PROFILES[id]));
}
