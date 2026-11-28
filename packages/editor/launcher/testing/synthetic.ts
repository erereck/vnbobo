/**
 * Pacotes SINTÉTICOS para os testes da atualização (nada de conteúdo dos jogos): a pasta `VNbobo/` no formato do
 * gerador do pacote portátil, pequena (Node falso de alguns MB, "fontes" de bytes gerados) ou EXECUTÁVEL (o Node
 * desta máquina por link físico de uma cópia em cache e um `server.mjs` que importa a entrada de verdade,
 * `launcher/updatable.ts`, pelo endereço do arquivo — o Node roda o `.ts` tirando os tipos).
 */
import { randomBytes, createHash } from 'node:crypto';
import { copyFileSync, existsSync, linkSync, mkdirSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join, resolve } from 'node:path';
import { pathToFileURL } from 'node:url';

const EDITOR_DIR = resolve(import.meta.dirname, '..', '..');

export interface SyntheticStageOptions {
  /** Pasta onde criar `VNbobo/` (apagada antes). */
  readonly dir: string;
  /** Node de verdade + servidor de verdade (o `VNbobo.cmd` consegue abrir). */
  readonly runnable?: boolean;
  /** Muda o conteúdo da parte `app` (o "editor" desta versão). */
  readonly appMarker?: string;
  /** Tamanho do Node falso (quando não é executável). Padrão 1 MB. */
  readonly nodeBytes?: number;
  /** Quantas "fontes". Padrão 24. */
  readonly fontFiles?: number;
  /** Semente dos bytes gerados (mesma semente = mesmas partes `node` e `fonts`). */
  readonly seed?: string;
}

/** Bytes determinísticos a partir de uma semente (SHA-256 em contador). */
export function seededBytes(seed: string, size: number): Uint8Array {
  const out = new Uint8Array(size);
  let at = 0;
  for (let i = 0; at < size; i++) {
    const block = createHash('sha256').update(`${seed}:${i}`).digest();
    out.set(block.subarray(0, Math.min(block.length, size - at)), at);
    at += block.length;
  }
  return out;
}

/** Cópia do Node desta máquina num cache temporário (o de `Program Files` não aceita link físico). */
export function cachedNodeExe(): string {
  const dir = join(tmpdir(), 'vnbobo-u1-node', process.version);
  const exe = join(dir, process.platform === 'win32' ? 'node.exe' : 'node');
  if (!existsSync(exe) || statSync(exe).size !== statSync(process.execPath).size) {
    mkdirSync(dir, { recursive: true });
    const tmp = `${exe}.${randomBytes(3).toString('hex')}.tmp`;
    copyFileSync(process.execPath, tmp);
    rmSync(exe, { force: true });
    try {
      linkSync(tmp, exe);
    } catch {
      copyFileSync(tmp, exe);
    }
    rmSync(tmp, { force: true });
  }
  return exe;
}

/** `server.mjs` executável: a entrada de verdade do pacote com versões + a rota de atualização. */
export function runnableServerSource(): string {
  const imp = (p: string): string => JSON.stringify(pathToFileURL(p).href);
  return [
    `import { runUpdatable } from ${imp(join(EDITOR_DIR, 'launcher', 'updatable.ts'))};`,
    `import { ROUTE } from ${imp(join(EDITOR_DIR, 'dev', 'update-route.ts'))};`,
    'await runUpdatable(import.meta.dirname, [ROUTE]);',
    '',
  ].join('\n');
}

const write = (path: string, data: string | Uint8Array): void => {
  mkdirSync(dirname(path), { recursive: true });
  writeFileSync(path, data);
};

/** Cria `<dir>/VNbobo/` e devolve o caminho dela. */
export function syntheticStage(opts: SyntheticStageOptions): string {
  const stage = join(opts.dir, 'VNbobo');
  rmSync(stage, { recursive: true, force: true });
  const seed = opts.seed ?? 'vnbobo-sintetico';
  const marker = opts.appMarker ?? 'editor-1';
  if (opts.runnable) {
    mkdirSync(join(stage, 'node'), { recursive: true });
    linkSync(cachedNodeExe(), join(stage, 'node', 'node.exe'));
    write(join(stage, 'app', 'server.mjs'), runnableServerSource());
  } else {
    write(join(stage, 'node', 'node.exe'), seededBytes(`${seed}:node`, opts.nodeBytes ?? 1024 * 1024));
    write(join(stage, 'app', 'server.mjs'), `// servidor sintético ${marker}\nexport {};\n`);
  }
  write(join(stage, 'node', 'LICENSE'), 'MIT (sintético)\n');
  write(
    join(stage, 'app', 'web', 'index.html'),
    `<!doctype html><meta charset="utf-8"><title>VNbobo</title><div id="root" data-marker="${marker}"></div>\n`,
  );
  write(join(stage, 'app', 'web', 'assets', `index-${marker}.js`), `console.log(${JSON.stringify(marker)});\n`);
  write(join(stage, 'app', 'chunks', 'parte.mjs'), `export const marker = ${JSON.stringify(marker)};\n`);
  write(join(stage, 'app', 'player', 'index.html'), '<!doctype html><title>Jogo</title>\n');
  write(join(stage, 'app', 'LICENSE'), 'MIT (sintético)\n');
  for (let i = 0; i < (opts.fontFiles ?? 24); i++)
    write(
      join(stage, 'app', 'node_modules', '@fontsource', `fonte-${i % 4}`, 'files', `f-${i}-latin-400-normal.woff2`),
      seededBytes(`${seed}:font:${i}`, 4096 + i * 97),
    );
  write(join(stage, 'app', 'node_modules', 'sharp', 'package.json'), '{"name":"sharp","version":"0.0.0-sintetico"}\n');
  write(join(stage, 'COMO_USAR.txt'), '﻿Guia sintético\r\n');
  return stage;
}
