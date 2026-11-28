/**
 * Entrada do PACOTE PORTÁTIL COM VERSÕES (F7, U1): o `VNbobo.cmd` roda `versoes\<versão>\node\node.exe
 * versoes\<versão>\app\server.mjs`, e o `server.mjs` empacotado chama `runUpdatable(<pasta app>, rotas)`.
 * Faz o que o `portable.ts` faz (build do editor em `app/web`, projetos em `Documentos\VNbobo`, cache em
 * `%LOCALAPPDATA%\VNbobo\cache`, player em `app/player`) e mais:
 *
 * - depois de Atualizar/Voltar, abre na MESMA porta (a origem do navegador é a chave do IndexedDB: diário de
 *   recuperação, Recentes e preferências continuam) e sem abrir outra janela — a página que pediu espera e
 *   recarrega sozinha;
 * - registra o reinício: grava a porta, fecha o servidor e sai com 75 (o `VNbobo.cmd` lê `atual.txt` e abre a
 *   versão nova);
 * - quando abriu de verdade: confirma a troca (`pendente.txt` sai — senão o `.cmd` voltaria para a anterior),
 *   apaga as versões velhas e as pastas do pacote antigo, mostra o aviso guardado e confere a versão nova (no
 *   máximo 1× por dia, se ligado);
 * - W19: põe na raiz o `VNbobo.cmd` que faltar (o pacote que veio do Novelo só tem o `Novelo.cmd`) e o `LEIA-ME.txt` da
 *   versão em uso; o `COMO_USAR.txt` do Novelo ganha a nota do nome novo (`refreshRootDocs`).
 *
 * Fora do pacote com versões, é o `portable.ts` de sempre.
 */
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import type { EditorRoute } from '../dev/project-server.ts';
import { runLauncher } from './main.ts';
import { chooseProjectsDir } from './portable.ts';
import { RESTART_EXIT_CODE, UPDATE_TIMING } from './update/config.ts';
import { setRestartHandler, updaterFor } from './update/instance.ts';
import { detectLayout, readRestartNote, writeRestartNote } from './update/layout.ts';
import { ensureLauncherCmd, refreshRootDocs } from './update/package-files.ts';

/**
 * Argumentos extras depois de um reinício pedido pela atualização (`--port <a mesma> --no-open`) — valem também
 * para a versão anterior quando a nova não abre e o `VNbobo.cmd` volta (a página que espera está nessa porta).
 */
export function restartArgs(versionDir: string, now = Date.now()): string[] {
  const found = detectLayout(versionDir);
  if (!found) return [];
  const note = readRestartNote(found.layout, UPDATE_TIMING.restartFileMs, now);
  return note ? ['--port', String(note.port), '--no-open'] : [];
}

export interface UpdatableOptions {
  /** Saída do processo (testes trocam). */
  exit?: (code: number) => never;
  argv?: readonly string[];
}

export async function runUpdatable(
  appDir: string,
  routes: EditorRoute[] = [],
  opts: UpdatableOptions = {},
): Promise<void> {
  const exit = opts.exit ?? ((code: number) => process.exit(code));
  const versionDir = resolve(appDir, '..');
  const found = detectLayout(versionDir);
  const local = process.env['LOCALAPPDATA'];
  const argv = [...(opts.argv ?? process.argv.slice(2)), ...restartArgs(versionDir)];
  const projects = chooseProjectsDir();
  const running = await runLauncher(
    {
      dist: join(appDir, 'web'),
      projectsDir: projects.dir,
      ...(projects.legacyWithGames ? { legacyProjectsDir: projects.legacyWithGames } : {}),
      cacheDir: local ? join(local, 'VNbobo', 'cache') : join(tmpdir(), 'vnbobo-cache'),
      repoRoot: versionDir,
      playerDist: join(appDir, 'player'),
      routes,
    },
    argv,
  );
  if (running.reused) exit(0);
  if (!found) return;
  const log = (m: string): void => console.log(`[vnbobo] ${m}`);
  // W19 (rename): o pacote que se atualizou de antes do rename ganha o `VNbobo.cmd` ao lado do `Novelo.cmd`
  if (ensureLauncherCmd(found.layout) === 'created')
    log('VNbobo.cmd criado ao lado do Novelo.cmd (os dois abrem o editor).');
  // W19: o LEIA-ME da raiz passa a ser o desta versão e o guia do Novelo ganha a nota do nome novo
  const docs = refreshRootDocs(found.layout, appDir);
  if (docs.readme === 'updated') log('LEIA-ME.txt desta pasta: o da versão em uso.');
  if (docs.guide === 'updated') log('COMO_USAR.txt desta pasta: com a nota do nome novo (VNbobo).');
  setRestartHandler(async (req) => {
    writeRestartNote(found.layout, {
      port: running.port,
      at: new Date().toISOString(),
      from: req.from,
      to: req.to,
    });
    log(`abrindo de novo na versão ${req.to}…`);
    // um instante para a última resposta sair; depois fecha (a página espera a versão nova responder)
    await new Promise((r) => setTimeout(r, 300));
    await running.close();
    exit(RESTART_EXIT_CODE);
  });
  const updater = updaterFor(versionDir, log);
  if (!updater) return;
  // confirma a troca na hora; a faxina (versões velhas, pacote antigo) corre em segundo plano
  void updater.confirmStarted();
  updater.start();
}
