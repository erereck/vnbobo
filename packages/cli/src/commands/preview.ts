/**
 * `vnbobo preview <projeto> [--port 5173] [--host]` — servidor de prévia: o player pelo servidor
 * de desenvolvimento do Vite (recarga ao editar o player) + `/game/*` lido ao vivo da pasta do
 * projeto, com `build.json` sintetizado e variantes de imagem geradas sob demanda
 * (`../server-preview.ts`). `--host` abre na rede local (celular na mesma rede). Dono: T11 CLI.
 */
import { resolve } from 'node:path';
import { CliError, UsageError, displayPath } from '../config.ts';
import { vnboboPaths } from '../paths.ts';
import { locateForCommand } from '../project-dir.ts';
import { startPreviewServer, type PreviewOptions } from '../server-preview.ts';
import type { CliIO, CommandRun } from '../types.ts';
import { printCliError } from './report.ts';

export function parsePort(value: string | boolean | undefined, fallback: number): number {
  if (value === undefined || typeof value === 'boolean') return fallback;
  const n = Number(value);
  if (!Number.isInteger(n) || n < 0 || n > 65535) throw new UsageError(`--port inválida: ${value}`);
  return n;
}

/**
 * Sobe a prévia e espera até Ctrl+C (ou até `signal` abortar, nos testes). Devolve o código de saída.
 */
export async function previewCommand(
  id: string,
  io: CliIO,
  opts: PreviewOptions & { signal?: AbortSignal } = {},
): Promise<number> {
  const paths = opts.paths ?? vnboboPaths();
  let server;
  try {
    server = await startPreviewServer(id, { ...opts, paths, log: (m) => io.out(m) });
  } catch (e) {
    if (e instanceof CliError) {
      printCliError(io, e);
      return 1;
    }
    throw e;
  }
  io.out(`Prévia de ${id}: ${server.url}`);
  io.out(`  modo desenvolvedor: ${server.url}?dev=1 · começar num slide: ${server.url}?slide=<id>`);
  for (const u of server.lanUrls) io.out(`  na rede local (celular): ${u}`);
  if (opts.host && !server.lanUrls.length) io.out('  (nenhum endereço de rede local encontrado)');
  io.out(
    `  dados lidos ao vivo de ${displayPath(server.projectDir, paths.root)} (recarregue a página depois de reimportar); ` +
      'imagens convertidas sob demanda (cache compartilhado com o build).',
  );
  io.out('  Ctrl+C para sair.');
  await new Promise<void>((done) => {
    const stop = (): void => {
      process.off('SIGINT', stop);
      process.off('SIGTERM', stop);
      done();
    };
    process.on('SIGINT', stop);
    process.on('SIGTERM', stop);
    opts.signal?.addEventListener('abort', stop, { once: true });
  });
  await server.close();
  io.out('Prévia encerrada.');
  return 0;
}

export const run: CommandRun = async (positionals, values, io) => {
  let port: number;
  try {
    port = parsePort(values['port'], 5173);
  } catch (e) {
    if (e instanceof UsageError) {
      io.err(e.message);
      return 2;
    }
    throw e;
  }
  // F8.01: `<projeto>` ou `--dir`/VNBOBO_PROJECT_DIR (dados lidos AO VIVO da pasta; variantes no `--cache`) — depois
  // das opções: uso errado (2) vence a pasta errada (1)
  const loc = locateForCommand(
    positionals,
    values,
    io,
    'vnbobo preview <projeto> | --dir <pasta-do-projeto> [--port 5173] [--host] [--player-dist <pasta>] [--cache <pasta>]',
    { unsupported: ['out'], command: 'preview' },
  );
  if (typeof loc === 'number') return loc;
  const dist = values['player-dist'];
  return previewCommand(loc.id, io, {
    paths: loc.paths,
    port,
    host: values['host'] === true,
    ...(typeof dist === 'string' && dist ? { player: { static: resolve(dist) } } : {}),
  });
};
