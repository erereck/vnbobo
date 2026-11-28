/**
 * Catálogo PRIVADO de jogos (`local/games.json`): id → título, perfil, fontes (.pptm) e
 * pasta de renders. Fica fora do git porque contém caminhos locais do usuário.
 */
import { existsSync, readFileSync } from 'node:fs';
import { FormatError, runValidator, v, type ChapterId } from '@vnbobo/format';

export interface CatalogSource {
  chapter: ChapterId;
  title?: string;
  /** Caminho absoluto do original (SOMENTE LEITURA). */
  file: string;
  /** Pasta em `local/renders/` com os PNGs do PowerPoint. */
  renders?: string;
}

export interface CatalogGame {
  title: string;
  /** Perfil embutido (`subteste`, `salve`, `generic`) ou caminho de um JSON de perfil. */
  profile: string;
  /** Pasta `Data` (tabelas `.lab`, `Musicas/`). */
  dataDir?: string;
  sources: CatalogSource[];
}

export type GameCatalog = Record<string, CatalogGame>;

const sourceV = v.object<CatalogSource>('fonte do catálogo', {
  chapter: v.string({ pattern: /^[a-z0-9][a-z0-9_-]*$/, desc: 'ID de capítulo' }),
  title: v.optional(v.string()),
  file: v.string({ min: 1 }),
  renders: v.optional(v.string()),
});

const gameV = v.object<CatalogGame>('jogo do catálogo', {
  title: v.string(),
  profile: v.string({ min: 1 }),
  dataDir: v.optional(v.string()),
  sources: v.array(sourceV, { min: 1 }),
});

/** Lê e valida o catálogo (chaves começando com `$` são comentários). */
export function loadCatalog(path: string): GameCatalog {
  if (!existsSync(path))
    throw new FormatError(`Catálogo não encontrado: ${path} (crie local/games.json; ver docs/ARQUITETURA.md)`);
  const raw = JSON.parse(readFileSync(path, 'utf8')) as Record<string, unknown>;
  const out: GameCatalog = {};
  for (const [id, value] of Object.entries(raw)) {
    if (id.startsWith('$')) continue;
    const r = runValidator(gameV, value, `$.${id}`);
    if (!r.ok) throw new FormatError(`Catálogo inválido (${id})`, r.errors);
    out[id] = r.value;
  }
  return out;
}
