/**
 * Onde as coisas ficam (convenção do projeto; tudo em `local/` é PRIVADO e fora do git):
 *
 *   local/games.json              catálogo dos jogos a importar (caminhos dos originais)
 *   local/projects/<id>/          projeto importado (formato novelo/1)
 *   local/dist/<id>/              site estático gerado (`vnbobo build`)
 *   local/renders/<key>/sNNNN.png renders do PowerPoint (referência de fidelidade)
 *   local/fidelity/<id>/          relatório de fidelidade (capturas, diffs, HTML)
 *   local/.cache/                 cache do pipeline de assets
 *
 * F8.01: um projeto em QUALQUER pasta (`--dir`) ganha um `VnboboPaths` próprio em `project-dir.ts`
 * (`locateProject`): `projects` = a pasta de cima do projeto, saída/cache ao lado dele quando mora fora do
 * repositório; os caches da própria engine continuam em `local/.cache` (`engineCache`).
 */
import { resolve } from 'node:path';

/** Raiz do monorepo (este arquivo fica em packages/cli/src). */
export const REPO_ROOT = resolve(import.meta.dirname, '..', '..', '..');

export interface VnboboPaths {
  root: string;
  local: string;
  catalog: string;
  projects: string;
  dist: string;
  renders: string;
  fidelity: string;
  /** Cache do PIPELINE do projeto (`assets/` — variantes e pedaços —, `preview/<id>/`). */
  cache: string;
  /**
   * F8.01: cache da PRÓPRIA engine (o bundle do player gerado quando as fontes estão mais novas que
   * `packages/player/dist`, o cache do Vite da prévia) — compartilhado por todos os projetos. Ausente = `cache` (o
   * de sempre; o editor monta os seus `VnboboPaths` sem ele).
   */
  engineCache?: string;
}

export function vnboboPaths(root: string = REPO_ROOT): VnboboPaths {
  const local = resolve(root, 'local');
  return {
    root,
    local,
    catalog: resolve(local, 'games.json'),
    projects: resolve(local, 'projects'),
    dist: resolve(local, 'dist'),
    renders: resolve(local, 'renders'),
    fidelity: resolve(local, 'fidelity'),
    cache: resolve(local, '.cache'),
  };
}

export function projectDir(id: string, paths: VnboboPaths = vnboboPaths()): string {
  return resolve(paths.projects, id);
}

export function distDir(id: string, paths: VnboboPaths = vnboboPaths()): string {
  return resolve(paths.dist, id);
}

/** F8.01: a pasta dos caches da engine (`engineCache`, ou o `cache` de sempre). */
export function engineCacheDir(paths: VnboboPaths): string {
  return paths.engineCache ?? paths.cache;
}
