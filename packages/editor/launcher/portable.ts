/**
 * Entrada do PACOTE PORTÁTIL (`launcher/package.ts` empacota isto em `app/server.mjs`): o `VNbobo.cmd`
 * roda `node\node.exe app\server.mjs`. Pastas relativas ao próprio pacote — o build do editor em
 * `app/web` — e FORA dele os projetos (`Documentos\VNbobo`, criada na 1ª vez; `--projects` muda) e o
 * cache de imagens (`%LOCALAPPDATA%\VNbobo\cache`): atualizar o VNbobo = trocar a pasta do zip, sem
 * tocar nos projetos.
 */
import { execFileSync } from 'node:child_process';
import { existsSync, readdirSync } from 'node:fs';
import { homedir, tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import type { EditorRoute } from '../dev/project-server.ts';
import { runLauncher } from './main.ts';

/**
 * "Documentos" de verdade no Windows (pode estar no OneDrive: `…\OneDrive\Documentos`) — a pasta
 * `Personal` do registro, com as variáveis expandidas; senão `%USERPROFILE%\Documents`.
 */
export function documentsDir(env: NodeJS.ProcessEnv = process.env): string {
  const home = env['USERPROFILE'] ?? homedir();
  if (process.platform === 'win32') {
    try {
      const out = execFileSync(
        'reg',
        ['query', 'HKCU\\Software\\Microsoft\\Windows\\CurrentVersion\\Explorer\\User Shell Folders', '/v', 'Personal'],
        { encoding: 'utf8', windowsHide: true, timeout: 3000 },
      );
      const m = /Personal\s+REG_(?:EXPAND_)?SZ\s+(.+)/.exec(out);
      const raw = m?.[1]?.trim();
      if (raw) return raw.replace(/%([^%]+)%/g, (all, name: string) => env[name] ?? all);
    } catch {
      // sem registro: o padrão
    }
  }
  return join(home, 'Documents');
}

/** Nome da pasta de projetos em "Documentos". */
export const PROJECTS_FOLDER = 'VNbobo';
/** W19 (rename): a pasta de projetos de ANTES de 24/10/2026, quando o VNbobo se chamava Novelo. */
export const LEGACY_PROJECTS_FOLDER = 'Novelo';

/** A pasta tem algum jogo (uma pasta com `project.json` logo abaixo)? Pasta ausente/ilegível = não. */
export function hasProjectFolders(dir: string): boolean {
  try {
    return readdirSync(dir, { withFileTypes: true }).some(
      (e) => e.isDirectory() && !e.name.startsWith('.') && existsSync(join(dir, e.name, 'project.json')),
    );
  } catch {
    return false;
  }
}

/** A pasta de projetos escolhida e, quando a antiga (`Documentos\Novelo`) tem jogos e NÃO é a usada, ela. */
export interface ProjectsDirChoice {
  readonly dir: string;
  readonly legacyWithGames: string | null;
}

/**
 * Pasta de projetos padrão do pacote portátil: `Documentos\VNbobo`. W19 (rename): quem já tem os jogos em
 * `Documentos\Novelo` (o nome de antes) continua nela — nada é movido nem copiado (a janela preta diz qual pasta é):
 *
 * - só a antiga existe → a antiga;
 * - as duas existem, a nova SEM jogo e a antiga com → a antiga (a nova foi criada à mão, vazia — ex.: seguindo o
 *   LEIA-ME —, e os jogos estão na antiga);
 * - as duas com jogos → a nova, e `legacyWithGames` = a antiga: a janela preta e a tela Abrir avisam que os jogos de
 *   lá não aparecem e dizem para mover (`ProjectServerOptions.legacyLocal`);
 * - senão → a nova.
 */
export function chooseProjectsDir(
  env: NodeJS.ProcessEnv = process.env,
  exists: (path: string) => boolean = existsSync,
  hasGames: (path: string) => boolean = hasProjectFolders,
): ProjectsDirChoice {
  const docs = documentsDir(env);
  const now = join(docs, PROJECTS_FOLDER);
  const before = join(docs, LEGACY_PROJECTS_FOLDER);
  if (!exists(before)) return { dir: now, legacyWithGames: null };
  if (!exists(now)) return { dir: before, legacyWithGames: null };
  if (!hasGames(before)) return { dir: now, legacyWithGames: null };
  if (!hasGames(now)) return { dir: before, legacyWithGames: null };
  return { dir: now, legacyWithGames: before };
}

/** Só a pasta (`chooseProjectsDir`). */
export function defaultProjectsDir(
  env: NodeJS.ProcessEnv = process.env,
  exists: (path: string) => boolean = existsSync,
  hasGames: (path: string) => boolean = hasProjectFolders,
): string {
  return chooseProjectsDir(env, exists, hasGames).dir;
}

export async function runPortable(appDir: string, routes: EditorRoute[] = []): Promise<void> {
  const local = process.env['LOCALAPPDATA'];
  const projects = chooseProjectsDir();
  const running = await runLauncher(
    {
      dist: join(appDir, 'web'),
      projectsDir: projects.dir,
      ...(projects.legacyWithGames ? { legacyProjectsDir: projects.legacyWithGames } : {}),
      cacheDir: local ? join(local, 'VNbobo', 'cache') : join(tmpdir(), 'vnbobo-cache'),
      repoRoot: resolve(appDir, '..'),
      playerDist: join(appDir, 'player'),
      routes,
    },
    process.argv.slice(2),
  );
  if (running.reused) process.exit(0);
}
