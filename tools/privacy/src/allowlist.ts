/**
 * Lista de permissões EXPLÍCITA e CURTA (PLANO_F7 L1: "títulos dos jogos e números de slide nos docs — pergunta 7").
 * Cada entrada diz QUAIS termos, de QUAIS tipos, em QUAIS caminhos, por quê, e QUEM aceitou:
 * - `autor`: aceita pelo autor do projeto;
 * - `padrao`: o padrão de uma pergunta do PLANO_F7 §5 ("o padrão vale até ele responder");
 * - `regra`: decorre de uma regra já escrita (ex. o token SINTÉTICO do canário — regra 3 do PLANO_F7);
 * - `proposta`: sugerida pelo L1 e AINDA NÃO aceita — o achado continua BLOQUEANDO (fica listado para o autor).
 *
 * Termo PÚBLICO (título de jogo, nome do autor que está no LICENSE, token sintético) vai por extenso em `terms`;
 * termo PRIVADO (um falante que também é palavra comum, uma fala citada num doc) vai só pelo ID do relatório em
 * `entryIds` (HMAC com o sal de `local/privacy/salt`) — a lista nunca carrega conteúdo dos jogos.
 */
import { existsSync, readFileSync } from 'node:fs';
import type { FindingKind } from './config.ts';
import { normTerm } from './normalize.ts';

export type Acceptance = 'autor' | 'padrao' | 'regra' | 'proposta';

export interface AllowEntry {
  id: string;
  kinds: FindingKind[];
  /** Termos públicos, normalizados (sem acento, minúsculas, palavras separadas por espaço). */
  terms?: string[];
  /** IDs (HMAC) de entradas do dicionário, para termos privados. */
  entryIds?: string[];
  /** Globs de caminho (relativos à raiz da árvore) onde vale. */
  paths: string[];
  reason: string;
  accepted: Acceptance;
  /** Pergunta do PLANO_F7 §5 que decide (quando for o caso). */
  question?: number;
}

export interface AllowlistFile {
  format: 'novelo-privacy-allowlist/1';
  entries: AllowEntry[];
}

/** Glob simples → regex (`**` atravessa pastas; `*` não; `?` um caractere). Caminhos com `/`. */
export function globToRegExp(glob: string): RegExp {
  let re = '';
  for (let i = 0; i < glob.length; i++) {
    const c = glob[i] as string;
    if (c === '*') {
      if (glob[i + 1] === '*') {
        i++;
        if (glob[i + 1] === '/') {
          i++;
          re += '(?:.*/)?';
        } else re += '.*';
      } else re += '[^/]*';
    } else if (c === '?') re += '[^/]';
    else re += c.replace(/[.+^${}()|[\]\\]/g, '\\$&');
  }
  return new RegExp(`^${re}$`);
}

export const matchesGlob = (path: string, globs: readonly string[]): boolean =>
  globs.some((g) => globToRegExp(g).test(path));

/** O que se sabe do achado para conferir a lista. */
export interface AllowQuery {
  path: string;
  kind: FindingKind;
  /** Trecho casado e termo do dicionário (crus — normalizados aqui). */
  values: readonly string[];
  /** ID (HMAC) da entrada do dicionário, se houver. */
  entryId?: string;
}

export class Allowlist {
  readonly entries: readonly AllowEntry[];
  private readonly compiled: { entry: AllowEntry; paths: RegExp[]; terms: Set<string>; ids: Set<string> }[];

  constructor(entries: readonly AllowEntry[]) {
    this.entries = entries;
    this.compiled = entries.map((entry) => ({
      entry,
      paths: entry.paths.map(globToRegExp),
      terms: new Set((entry.terms ?? []).map(normTerm)),
      ids: new Set(entry.entryIds ?? []),
    }));
  }

  /**
   * A entrada que cobre o achado, ou `undefined`. Entradas `proposta` também são devolvidas — quem chama decide
   * (elas NÃO tiram o bloqueio).
   */
  find(q: AllowQuery): AllowEntry | undefined {
    const norm = q.values.map(normTerm);
    for (const c of this.compiled) {
      if (!c.entry.kinds.includes(q.kind)) continue;
      if (!c.paths.some((p) => p.test(q.path))) continue;
      if ((q.entryId && c.ids.has(q.entryId)) || norm.some((v) => c.terms.has(v))) return c.entry;
    }
    return undefined;
  }
}

/** Lê a lista (arquivo ausente = lista vazia). Valida o mínimo e recusa entrada sem motivo ou sem aceite. */
export function loadAllowlist(file: string): Allowlist {
  if (!existsSync(file)) return new Allowlist([]);
  const json = JSON.parse(readFileSync(file, 'utf8')) as Partial<AllowlistFile>;
  if (json.format !== 'novelo-privacy-allowlist/1' || !Array.isArray(json.entries))
    throw new Error(`${file}: formato desconhecido (esperado novelo-privacy-allowlist/1)`);
  for (const e of json.entries) {
    if (!e.id || !e.reason || !['autor', 'padrao', 'regra', 'proposta'].includes(e.accepted))
      throw new Error(
        `${file}: a entrada "${e.id ?? '?'}" precisa de id, motivo e aceite (autor | padrao | regra | proposta)`,
      );
    if (!(e.terms?.length || e.entryIds?.length) || !e.paths?.length || !e.kinds?.length)
      throw new Error(`${file}: a entrada "${e.id}" precisa de termos (ou IDs), caminhos e tipos`);
  }
  return new Allowlist(json.entries);
}
