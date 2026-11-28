/**
 * VARIÁVEIS que os minigames da ENGINE leem/escrevem PELO NOME da configuração (F6, L05 — correção final): a batalha
 * lê a vida máxima em `maxHpVar` (padrão `Vida`) e o deck em `deckVar` (`cards`); o deck e a loja, o dinheiro em
 * `money` (`Dinheiro`) e as cartas em `list` (`cards`); o labirinto guarda o estado em `vars.spawn/keys/used/
 * returnPoint` (`maze_spawn`, `maze_keys`, `maze_used`, `maze_return`). Nenhuma expressão cita essas variáveis — o
 * percurso de expressões (`forEachExprSite`) não as vê —, mas excluir uma delas ou renomeá-la sem trocar a
 * configuração faz o minigame ler/escrever uma variável que não existe. Por isso elas CONTAM como uso (inclusive pelo
 * PADRÃO, quando a chave falta na configuração — o mesmo de `MODULE_TABLES` para as tabelas): a grade mostra
 * "Minigame Batalha de cartas: vida máxima (pelo padrão)", o Excluir recusa e o Renomear ESCREVE o nome novo na
 * configuração.
 *
 * `MODULE_VARS` é uma CÓPIA das chaves de `@vnbobo/modules` (o registro não exporta as configurações), conferida por
 * teste contra `BATTLE_DEFAULTS`/`DECK_DEFAULTS`/`SHOP_DEFAULTS`/`MAZE_DEFAULTS`.
 *
 * PURO (sem DOM).
 */
import type { JsonValue, ModuleDecl, Project } from '@vnbobo/format';

/** Uma chave de configuração de minigame que diz o NOME de uma variável. */
export interface ModuleVarKey {
  /** Caminho da chave na configuração (`['vars', 'keys']` = `config.vars.keys`). */
  readonly path: readonly string[];
  /** O nome usado quando a configuração não tem a chave. */
  readonly default: string;
  /** O que a variável é para o minigame (pt-BR, na lista "Usos"). */
  readonly label: string;
}

/** Os minigames da engine (`builtin:<nome>`) que leem/escrevem variáveis pelo nome. */
export const MODULE_VARS: Readonly<Record<string, readonly ModuleVarKey[]>> = {
  battle: [
    { path: ['deckVar'], default: 'cards', label: 'cartas do jogador' },
    { path: ['maxHpVar'], default: 'Vida', label: 'vida máxima' },
  ],
  deck: [
    { path: ['list'], default: 'cards', label: 'cartas do jogador' },
    { path: ['money'], default: 'Dinheiro', label: 'dinheiro' },
  ],
  shop: [
    { path: ['money'], default: 'Dinheiro', label: 'dinheiro' },
    { path: ['list'], default: 'cards', label: 'cartas compradas' },
  ],
  maze: [
    { path: ['vars', 'spawn'], default: 'maze_spawn', label: 'ponto de chegada' },
    { path: ['vars', 'keys'], default: 'maze_keys', label: 'chaves pegas' },
    { path: ['vars', 'used'], default: 'maze_used', label: 'encontros usados' },
    { path: ['vars', 'returnPoint'], default: 'maze_return', label: 'volta da batalha' },
  ],
};

/** `builtin:<nome>` → nome; outra entrada (`scripts/…`) → `null` (a regra do registro de módulos). */
function builtinOf(entry: string): string | null {
  const m = /^builtin:([A-Za-z0-9_-]+)$/.exec(entry);
  return m ? (m[1] as string) : null;
}

/** O valor no caminho (`undefined` = a chave falta; outro tipo = `null`, o minigame usa o padrão e avisa). */
function at(config: JsonValue | undefined, path: readonly string[]): JsonValue | undefined {
  let cur: JsonValue | undefined = config;
  for (const k of path) {
    if (cur === undefined) return undefined;
    if (typeof cur !== 'object' || cur === null || Array.isArray(cur)) return undefined;
    cur = (cur as Record<string, JsonValue>)[k];
  }
  return cur;
}

/** Um uso de variável pela configuração de um minigame da engine. */
export interface ModuleVarUse {
  /** `ModuleDecl.id`. */
  readonly module: string;
  /** Nome mostrado (`ModuleDecl.title` ou o ID). */
  readonly title: string;
  readonly key: ModuleVarKey;
  /** O nome que o minigame usa (o escrito ou o padrão). */
  readonly variable: string;
  /** A chave está ESCRITA na configuração (`false` = vale o padrão do minigame). */
  readonly explicit: boolean;
}

/** As variáveis que os minigames da engine do projeto leem/escrevem pelo nome (escritas ou pelo padrão). */
export function moduleVarUses(project: Pick<Project, 'modules'>): ModuleVarUse[] {
  const out: ModuleVarUse[] = [];
  for (const decl of project.modules ?? []) {
    const name = builtinOf(decl.entry);
    for (const key of (name ? MODULE_VARS[name] : undefined) ?? []) {
      const v = at(decl.config as JsonValue | undefined, key.path);
      // tipo errado: o minigame avisa e usa o padrão (`readConfig`)
      const variable = typeof v === 'string' ? v : key.default;
      out.push({ module: decl.id, title: decl.title ?? decl.id, key, variable, explicit: typeof v === 'string' });
    }
  }
  return out;
}

/** O texto de um uso ("Minigame Batalha de cartas: vida máxima (pelo padrão)"). */
export function moduleVarUseText(u: Pick<ModuleVarUse, 'title' | 'key' | 'explicit'>): string {
  return `Minigame ${u.title}: ${u.key.label}${u.explicit ? '' : ' (pelo padrão)'}`;
}

/**
 * A configuração de `decl` com `name` escrito em cada chave de `keys` (renomear a variável: a chave que valia pelo
 * PADRÃO passa a ser escrita — senão o minigame continuaria procurando o nome velho). Cópia; o resto da configuração
 * fica igual (as subchaves de `vars` que já estavam ficam).
 */
export function withModuleVar(
  decl: ModuleDecl,
  keys: readonly ModuleVarKey[],
  name: string,
): NonNullable<ModuleDecl['config']> {
  const config = JSON.parse(JSON.stringify(decl.config ?? {})) as Record<string, JsonValue>;
  for (const key of keys) {
    let holder: Record<string, JsonValue> = config;
    for (const k of key.path.slice(0, -1)) {
      const next = holder[k];
      if (typeof next !== 'object' || next === null || Array.isArray(next)) holder[k] = {};
      holder = holder[k] as Record<string, JsonValue>;
    }
    holder[key.path[key.path.length - 1] as string] = name;
  }
  return config as NonNullable<ModuleDecl['config']>;
}
