/**
 * Variáveis que os MÓDULOS DA ENGINE (`builtin:<nome>`) leem e escrevem, resolvidas com os PADRÕES da
 * config (F6 — L03, para `logic.varNeverWritten`/`logic.varNeverRead`/`logic.conditionConstant`).
 *
 * CONTORNO do pedido `BuiltinModule.vars(config) → { reads, writes }` ao arquiteto dos minigames (PLANO_F6
 * §3; `packages/modules` não é deste pacote e o verificador só depende do formato): a tabela abaixo é
 * escrita aqui, com os mesmos padrões de `packages/modules/src/<módulo>/config.ts`, e um TESTE
 * (`test/logic-module-vars.test.ts`) a confere contra o código dos módulos — os padrões (`*_DEFAULTS`) e
 * as chaves que cada módulo passa a `ctx.vars.get/set`. Quando o pedido for atendido, isto vira uma
 * chamada a `BuiltinModule.vars` (o teste continua valendo).
 *
 * A config do projeto (`ModuleDecl.config`) troca o nome pela MESMA regra do kit (`readConfig`): a chave
 * com valor de texto vence o padrão; tipo errado mantém o padrão. Chave aninhada: `vars.keys`.
 */
import type { JsonObject, JsonValue, ModuleDecl, VariableName } from '@vnbobo/format';

/** Variáveis de um módulo: chave da config (caminho com `.`) → nome padrão. */
export interface ModuleVarSpec {
  /** Chave → variável PADRÃO (`*_DEFAULTS`). */
  defaults: Readonly<Record<string, VariableName>>;
  /** Chaves lidas (`ctx.vars.get`). */
  reads: readonly string[];
  /** Chaves escritas (`ctx.vars.set`). */
  writes: readonly string[];
}

/** Os 8 módulos da engine (`BUILTIN_MODULES`). Módulo sem variáveis = listas vazias. */
export const BUILTIN_MODULE_VARS: Readonly<Record<string, ModuleVarSpec>> = {
  // batalha: o deck do jogador e a vida máxima (lê); o resultado vai para as ações (não escreve)
  battle: { defaults: { deckVar: 'cards', maxHpVar: 'Vida' }, reads: ['deckVar', 'maxHpVar'], writes: [] },
  // deck na pausa (+ a loja como modo): o deck (lê/apaga) e o dinheiro (lê; a loja cobra)
  deck: { defaults: { list: 'cards', money: 'Dinheiro' }, reads: ['list', 'money'], writes: ['list', 'money'] },
  shop: { defaults: { list: 'cards', money: 'Dinheiro' }, reads: ['list', 'money'], writes: ['list', 'money'] },
  // labirinto: estado que atravessa salas, batalhas e saves
  maze: {
    defaults: {
      'vars.spawn': 'maze_spawn',
      'vars.keys': 'maze_keys',
      'vars.used': 'maze_used',
      'vars.returnPoint': 'maze_return',
    },
    reads: ['vars.spawn', 'vars.keys', 'vars.used', 'vars.returnPoint'],
    // o portal grava o ponto de chegada da próxima sala (`spawn`); chaves, encontros e a volta da batalha
    writes: ['vars.spawn', 'vars.keys', 'vars.used', 'vars.returnPoint'],
  },
  heli: { defaults: {}, reads: [], writes: [] },
  bird: { defaults: {}, reads: [], writes: [] },
  hovermaze: { defaults: {}, reads: [], writes: [] },
  surgery: { defaults: {}, reads: [], writes: [] },
};

function configValue(config: JsonObject | undefined, path: string): JsonValue | undefined {
  let cur: JsonValue | undefined = config;
  for (const k of path.split('.')) {
    if (cur === null || typeof cur !== 'object' || Array.isArray(cur)) return undefined;
    cur = (cur as JsonObject)[k];
  }
  return cur;
}

/** `builtin:<nome>` → nome; outra entrada (`scripts/…`) → `null`. */
export function builtinName(entry: string): string | null {
  return /^builtin:([A-Za-z0-9_-]+)$/.exec(entry)?.[1] ?? null;
}

/**
 * Variáveis lidas/escritas por um módulo DECLARADO (padrões + `ModuleDecl.config`). `null` = módulo de
 * SCRIPT (opaco: `VerifyOptions.scriptVars`). Módulo `builtin:` desconhecido = nada (não roda).
 */
export function moduleVars(decl: ModuleDecl): { reads: VariableName[]; writes: VariableName[] } | null {
  const name = builtinName(decl.entry);
  if (name === null) return null;
  const spec = BUILTIN_MODULE_VARS[name];
  if (!spec) return { reads: [], writes: [] };
  const nameOf = (key: string): VariableName => {
    const v = configValue(decl.config, key);
    return typeof v === 'string' ? v : (spec.defaults[key] as VariableName);
  };
  return { reads: spec.reads.map(nameOf), writes: spec.writes.map(nameOf) };
}
