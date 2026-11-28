/**
 * REGISTRO dos módulos da engine (`builtin:<nome>`). Dono: arquiteto dos minigames
 * (`docs/PLANO_F2.md`): módulo NOVO = pedido (uma linha aqui); o status de cada módulo é da tarefa
 * dona (no `src/<nome>/index.ts` dela).
 *
 * O runtime casa módulos pelo ID do PROJETO (`ModuleDecl.id`), que pode diferir do nome builtin
 * (`{ id: "batalha2", entry: "builtin:battle", config: {…} }`): `modulesForProject` devolve uma cópia
 * de cada `GameModule` com o ID do projeto, só para as declarações `builtin:` cujo status está
 * liberado. Quem cria o jogo (player, prévia do editor) passa essa lista em `GameOptions.modules`.
 */
import type { ModuleDecl, Project } from '@vnbobo/format';
import type { GameModule } from '@vnbobo/runtime/core';
import { MODULE as battle } from './battle/index.ts';
import { MODULE as bird } from './bird/index.ts';
import { MODULE as deck } from './deck/index.ts';
import { MODULE as heli } from './heli/index.ts';
import { MODULE as hovermaze } from './hovermaze/index.ts';
import { MODULE as maze } from './maze/index.ts';
import { MODULE as shop } from './shop/index.ts';
import { MODULE as surgery } from './surgery/index.ts';
import type { BuiltinModule, ModuleOption, ModuleStatus } from './types.ts';

/** Todos os módulos da engine, em ordem estável. */
export const BUILTIN_MODULES: readonly BuiltinModule[] = [battle, deck, shop, maze, heli, bird, hovermaze, surgery];

/** Módulo pelo nome builtin. */
export function builtinModule(name: string): BuiltinModule | undefined {
  return BUILTIN_MODULES.find((m) => m.name === name);
}

/** `builtin:<nome>` → nome; outra entrada (`scripts/…`) → `null`. */
export function builtinName(entry: string): string | null {
  const m = /^builtin:([A-Za-z0-9_-]+)$/.exec(entry);
  return m ? (m[1] as string) : null;
}

/**
 * Quais módulos registrar: `ready` (padrão — o que o jogador publicado vê), `beta` (ready + beta),
 * `all` (inclusive os esqueletos) ou uma LISTA de nomes builtin/IDs do projeto (ready + os da lista,
 * qualquer status) — o `?dev=1&modules=…` do player.
 */
export type ModuleInclude = 'ready' | 'beta' | 'all' | readonly string[];

function allowed(m: BuiltinModule, decl: ModuleDecl, include: ModuleInclude): boolean {
  if (m.status === 'ready') return true;
  if (include === 'all') return true;
  if (include === 'beta') return m.status === 'beta';
  if (include === 'ready') return false;
  return include.includes(m.name) || include.includes(decl.id);
}

const STATUS_ORDER: Record<ModuleStatus, number> = { stub: 0, beta: 1, ready: 2 };

/** Informação de um módulo DECLARADO no projeto (player: Configurações, painel dev). */
export interface ProjectModuleInfo {
  /** `ModuleDecl.id`. */
  id: string;
  /** Nome builtin (`null` = entrada que não é `builtin:`). */
  name: string | null;
  title: string;
  status: ModuleStatus | 'missing';
  /** Vai ser registrado com este `include`. */
  registered: boolean;
  options: readonly ModuleOption[];
}

export function projectModules(
  project: Pick<Project, 'modules'>,
  include: ModuleInclude = 'ready',
): ProjectModuleInfo[] {
  return (project.modules ?? []).map((decl) => {
    const name = builtinName(decl.entry);
    const m = name ? builtinModule(name) : undefined;
    return {
      id: decl.id,
      name,
      title: decl.title ?? m?.title ?? decl.id,
      status: m ? m.status : 'missing',
      registered: !!m && allowed(m, decl, include),
      options: m?.options ?? [],
    };
  });
}

/**
 * `GameModule`s para `GameOptions.modules`: um por declaração `builtin:` liberada, com o ID do projeto.
 * `log` recebe as declarações ignoradas (nome desconhecido, entrada que não é builtin).
 */
export function modulesForProject(
  project: Pick<Project, 'modules'>,
  opts: { include?: ModuleInclude; log?: (message: string) => void } = {},
): GameModule[] {
  const include = opts.include ?? 'ready';
  const out: GameModule[] = [];
  for (const decl of project.modules ?? []) {
    const name = builtinName(decl.entry);
    const m = name ? builtinModule(name) : undefined;
    if (!m) {
      opts.log?.(`módulo ${decl.id}: entrada "${decl.entry}" não é um módulo da engine`);
      continue;
    }
    if (!allowed(m, decl, include)) continue;
    out.push({ ...m.module, id: decl.id });
  }
  return out;
}

/**
 * Lê o parâmetro `?modules=` (dev): `all`, `beta` ou nomes separados por vírgula. Vazio/ausente =
 * `undefined` (o padrão `ready`).
 */
export function parseModuleInclude(text: string | null | undefined): ModuleInclude | undefined {
  const t = text?.trim();
  if (!t) return undefined;
  if (t === 'all' || t === 'beta' || t === 'ready') return t;
  const list = t
    .split(',')
    .map((s) => s.trim())
    .filter(Boolean);
  return list.length ? list : undefined;
}

/** Ordena por maturidade (para relatórios: os prontos primeiro). */
export function byStatus(a: { status: ModuleStatus }, b: { status: ModuleStatus }): number {
  return STATUS_ORDER[b.status] - STATUS_ORDER[a.status];
}
