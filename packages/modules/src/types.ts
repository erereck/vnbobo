/**
 * Tipos do registro de módulos (dono: arquiteto dos minigames). Cada módulo exporta UM `BuiltinModule`
 * em `src/<nome>/index.ts` (`export const MODULE`); o registro (`registry.ts`) junta todos.
 */
import type { JsonValue } from '@vnbobo/format';
import type { GameModule } from '@vnbobo/runtime/core';

/**
 * Maturidade do módulo. O player publicado registra SÓ os `ready` (os outros caem no cartão
 * "Vencer / Perder / Pular" do modo história — DECISOES #5); `?dev=1&modules=…` registra os outros
 * para testar (PLANO_F2 §1). Quem troca para `ready` é a tarefa dona, quando o critério de pronto
 * dela foi MEDIDO.
 */
export type ModuleStatus = 'stub' | 'beta' | 'ready';

/**
 * Opção do jogador para o módulo (Configurações do player — G7), gravada em
 * `PlayerProfile.prefs.modules[<id do projeto>][key]`. Desligada = chave ausente.
 */
export interface ModuleOption {
  key: string;
  /** Rótulo em pt-BR para o jogador. */
  label: string;
  kind: 'toggle';
  /** Valor gravado quando ligada (ex. `variant: 'original'`, `encounters: 'reduced'`). */
  on: JsonValue;
  /** Explicação curta (opcional). */
  help?: string;
}

export interface BuiltinModule {
  /** Nome em `builtin:<name>` (também o `GameModule.id` de fábrica). */
  name: string;
  /** Título para o jogador (cartão, configurações). */
  title: string;
  status: ModuleStatus;
  /** Tarefa dona (`G1`…`G6`) — só documentação. */
  owner: string;
  options?: readonly ModuleOption[];
  module: GameModule;
}
