/**
 * VERSÕES DO VNbobo PORTÁTIL (F7, U1 — docs/F7_DESENHO.md §12). Só quem publica o VNbobo roda, num terminal:
 *
 *   node packages/editor/launcher/release.ts --init-key [--key-id k1] [--role active|reserve] [--dir <pasta>]
 *     cria o par Ed25519 (PKCS#8 cifrado com senha) FORA do repositório — padrão `%LOCALAPPDATA%\VNbobo\signing`.
 *     Faça DUAS: `k1` (ativa) e `k2 --role reserve`; leve a `k2.pem` para um pendrive e apague daqui (o
 *     `k2.pub.json` fica: as versões embutem as duas chaves públicas).
 *
 *   node packages/editor/launcher/release.ts --release 0.9.0 --update-url <url do novelo-update.json>
 *        [--update-url <reserva>] --mirror <base das partes>/ [--mirror <reserva>/] [--note "texto"]…
 *        [--notes-file <arquivo>] [--min-from 0.8.0] [--key-id k1] [--keys-dir <pasta>] [--out <pasta>]
 *        [--stage <pasta VNbobo/ já montada>] [--revoke k1] [--sem-l1]
 *     monta o pacote (o gerador de sempre + o servidor com a atualização), separa as partes, roda a varredura de
 *     privacidade (a mínima da U1 + a do L1, `@vnbobo/privacy`; achou algo = NÃO assina; o L1 ausente ou quebrado
 *     também recusa — só com `--sem-l1`, de propósito, fica só a mínima), pede a senha (só com terminal) e grava
 *     em `<out>/<versão>/` as partes
 *     e o manifesto assinado, `<out>/novelo-update.json(.sig)` (o canal) e `<out>/VNbobo-portatil-<versão>.zip`
 *     (o pacote inteiro — o 1º zip com o atualizador). Publicar os arquivos é com você (Releases do GitHub +
 *     o endereço reserva). Nunca cria chave.
 *
 * Ganchos ligados na W14 (CONTRACT do editor, seção U1): `launcher/package.ts --init-key/--release` chama isto e o
 * `entrySource` dele usa `updatableEntrySource` (`launcher/updatable.ts` + todo `dev/*-route.ts`); o reempacotar
 * do servidor aqui (`bundleUpdatableServer`) continua (o resultado é o mesmo servidor).
 */
import { existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
import { routeFileNames } from '../dev/project-server.ts';
import { portableNoticeProblems } from './licenses.ts';
import { UpdateError } from './update/errors.ts';
import { defaultKeysDir, initKey, loadKeyFile, readPublicKeys } from './update/keys.ts';
import type { KeyRole } from './update/manifest.ts';
import { defaultNeedles } from './update/privacy.ts';
import { releaseL1Scan } from './update/privacy-l1.ts';
import { createRelease, type ReleaseResult } from './update/release-core.ts';
import { MIN_PASSPHRASE } from './update/sign.ts';

const EDITOR_DIR = resolve(import.meta.dirname, '..');
const REPO_ROOT = resolve(EDITOR_DIR, '..', '..');

/**
 * As rotas que o servidor do pacote embute: todo `dev/*-route.ts` (a MESMA lista do despachante do
 * `dev/project-server.ts` — W14: publicar, prévia, scripts, publicação na internet, importação e atualização).
 */
export function serverRouteFiles(editorDir = EDITOR_DIR): string[] {
  return routeFileNames(join(editorDir, 'dev')).map((f) => join(editorDir, 'dev', f));
}

/** Entrada gerada do servidor do pacote com versões. */
export function updatableEntrySource(editorDir = EDITOR_DIR): string {
  const imp = (p: string): string => JSON.stringify(pathToFileURL(p).href);
  const routes = serverRouteFiles(editorDir);
  return [
    `import { runUpdatable } from ${imp(join(editorDir, 'launcher', 'updatable.ts'))};`,
    ...routes.map((f, i) => `import { ROUTE as route${i} } from ${imp(f)};`),
    `await runUpdatable(import.meta.dirname, [${routes.map((_, i) => `route${i}`).join(', ')}]);`,
    '',
  ].join('\n');
}

/**
 * O minify do servidor empacotado (W18, VER-02): SÓ os espaços (`removeWhitespace`) — sem compressão e sem trocar
 * nomes: o código, as mensagens e as licenças (comentários `legal`) são os mesmos. Medido: a parte "servidor" da
 * atualização de 394.857 para 359.239 B (deflate 6). O mesmo no `launcher/package.ts`.
 */
export const SERVER_MINIFY = { compress: false, mangle: false, codegen: { removeWhitespace: true } } as const;

/**
 * Empacota `app/server.mjs` (+ `app/chunks/`) com a entrada do pacote com versões — a mesma configuração do
 * passo 2 do `launcher/package.ts` (tudo junto menos `sharp` e `vite`).
 */
export async function bundleUpdatableServer(appDir: string): Promise<void> {
  const work = mkdtempSync(join(tmpdir(), 'vnbobo-entrada-'));
  try {
    const entry = join(work, 'vnbobo-server-entry.ts');
    writeFileSync(entry, updatableEntrySource());
    rmSync(join(appDir, 'chunks'), { recursive: true, force: true });
    rmSync(join(appDir, 'server.mjs'), { force: true });
    const { build } = await import('vite');
    await build({
      configFile: false,
      root: EDITOR_DIR,
      logLevel: 'warn',
      publicDir: false,
      build: {
        ssr: entry,
        outDir: appDir,
        emptyOutDir: false,
        target: 'node24',
        minify: false,
        sourcemap: false,
        rolldownOptions: {
          external: ['sharp', 'vite'],
          output: {
            format: 'es',
            entryFileNames: 'server.mjs',
            chunkFileNames: 'chunks/[name]-[hash].mjs',
            // sem JSDoc no servidor do portátil: ~110 KB a menos na parte app da atualização; licenças (legal) ficam
            comments: { legal: true, annotation: true, jsdoc: false },
            // W18 (VER-02): só os ESPAÇOS saem (nada de compressão nem nomes trocados: o código e as mensagens são os
            // mesmos) — ~36 KB a menos na parte app (a W17 tinha passado da meta de 2,5 MB por 4,6 KB)
            minify: SERVER_MINIFY,
          },
        },
      },
      ssr: { noExternal: true, external: ['sharp', 'vite'], target: 'node' },
    } as Parameters<typeof build>[0]);
  } finally {
    rmSync(work, { recursive: true, force: true });
  }
}

/** Monta a pasta `VNbobo/` pelo gerador de sempre (sem guardar o zip dele) e troca o servidor. */
export async function stageUpdatable(log: (m: string) => void): Promise<{ stage: string; cleanup: () => void }> {
  const root = mkdtempSync(join(tmpdir(), 'vnbobo-versao-'));
  const { buildPortable } = await import('./package.ts');
  await buildPortable({ stage: root, out: join(root, 'descartar.zip'), log });
  const stage = join(root, 'VNbobo');
  log('servidor com a atualização…');
  await bundleUpdatableServer(join(stage, 'app'));
  return { stage, cleanup: () => rmSync(root, { recursive: true, force: true }) };
}

/** Senha pelo terminal, sem ecoar (só com TTY). */
export function askHidden(prompt: string): Promise<string> {
  const stdin = process.stdin;
  if (!stdin.isTTY) return Promise.reject(new UpdateError('key', 'A senha só é pedida num terminal (TTY).'));
  return new Promise((done, fail) => {
    process.stdout.write(prompt);
    let value = '';
    stdin.setRawMode(true);
    stdin.resume();
    stdin.setEncoding('utf8');
    const onData = (chunk: string): void => {
      for (const ch of chunk) {
        if (ch === '\r' || ch === '\n') {
          cleanup();
          process.stdout.write('\n');
          done(value);
          return;
        }
        if (ch === '\u0003') {
          cleanup();
          fail(new UpdateError('key', 'Cancelado.'));
          return;
        }
        if (ch === '\u0008' || ch === '\u007f') value = value.slice(0, -1);
        else value += ch;
      }
    };
    const cleanup = (): void => {
      stdin.off('data', onData);
      stdin.setRawMode(false);
      stdin.pause();
    };
    stdin.on('data', onData);
  });
}

interface Args {
  readonly flags: Map<string, string[]>;
  has(name: string): boolean;
  one(name: string): string | undefined;
  all(name: string): string[];
}

export function parseArgs(argv: readonly string[]): Args {
  const flags = new Map<string, string[]>();
  const bare = new Set(['--init-key', '--sem-l1']);
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i] as string;
    if (!a.startsWith('--')) throw new UpdateError('key', `Argumento inesperado: ${a}`);
    const v = bare.has(a) ? '' : argv[++i];
    if (v === undefined) throw new UpdateError('key', `Falta o valor de ${a}`);
    flags.set(a, [...(flags.get(a) ?? []), v]);
  }
  return {
    flags,
    has: (n) => flags.has(n),
    one: (n) => flags.get(n)?.at(-1),
    all: (n) => flags.get(n) ?? [],
  };
}

async function cliInitKey(args: Args): Promise<void> {
  const dir = resolve(args.one('--dir') ?? defaultKeysDir());
  const keyId = args.one('--key-id') ?? 'k1';
  const role = (args.one('--role') ?? 'active') as KeyRole;
  if (role !== 'active' && role !== 'reserve') throw new UpdateError('key', '--role é active ou reserve.');
  const pass = await askHidden(`Senha da chave "${keyId}" (mínimo ${MIN_PASSPHRASE} caracteres): `);
  const again = await askHidden('Repita a senha: ');
  if (pass !== again) throw new UpdateError('key', 'As senhas não batem — nada foi criado.');
  const r = initKey({ dir, keyId, role, passphrase: pass, repoRoot: REPO_ROOT });
  console.log(`Chave "${keyId}" (${role === 'active' ? 'ativa' : 'reserva'}) criada:`);
  console.log(`  privada (cifrada): ${r.privateFile}`);
  console.log(`  pública: ${r.publicFile}`);
  if (role === 'reserve') console.log('Leve a privada da RESERVA para um meio offline e apague esta cópia.');
}

async function cliRelease(args: Args): Promise<ReleaseResult> {
  const version = args.one('--release') as string;
  if (!process.stdin.isTTY) throw new UpdateError('key', '--release só roda num terminal (a senha é digitada).');
  const keysDir = resolve(args.one('--keys-dir') ?? defaultKeysDir());
  const keyId = args.one('--key-id') ?? 'k1';
  const keys = readPublicKeys(keysDir);
  if (!keys.some((k) => k.id === keyId))
    throw new UpdateError('key', `Não achei a chave pública "${keyId}" em ${keysDir} (crie com --init-key).`);
  if (!keys.some((k) => k.role === 'reserve'))
    console.log('Aviso: nenhuma chave RESERVA na pasta — sem ela, uma chave vazada só se troca com zip novo.');
  const notesFile = args.one('--notes-file');
  const notes = [
    ...(notesFile
      ? readFileSync(notesFile, 'utf8')
          .split(/\r?\n/)
          .map((l) => l.trim())
          .filter(Boolean)
      : []),
    ...args.all('--note'),
  ];
  const out = resolve(args.one('--out') ?? join(REPO_ROOT, 'local', 'dist', 'vnbobo-editor', 'versoes'));
  const given = args.one('--stage');
  const log = (m: string): void => console.log(m);
  // o L1 é obrigatório (falha fechada): ausente ou quebrado = recusa antes de montar qualquer coisa
  const l1 = await releaseL1Scan(REPO_ROOT, { skip: args.has('--sem-l1'), log });
  const staged = given ? { stage: resolve(given), cleanup: () => undefined } : await stageUpdatable(log);
  try {
    // os avisos de licença (W15, achado da AC1): a pasta montada à parte (--stage) também precisa deles — senão nada
    // é assinado (as partes levam node/LICENSE, app/THIRD_PARTY.txt, app/node_modules/THIRD_PARTY.txt…)
    const notices = portableNoticeProblems((rel) => {
      const p = join(staged.stage, ...rel.split('/'));
      return existsSync(p) ? readFileSync(p, 'utf8') : null;
    });
    if (notices.length)
      throw new UpdateError(
        'bad-layout',
        `O pacote montado não tem os avisos de licença (nada foi assinado): ${notices.join('; ')}.`,
      );
    const minFrom = args.one('--min-from');
    const r = await createRelease({
      stage: staged.stage,
      version,
      manifestUrls: args.all('--update-url'),
      mirrors: args.all('--mirror'),
      keys,
      notes,
      ...(minFrom ? { minFrom } : {}),
      date: new Date().toISOString().slice(0, 10),
      revoke: args.all('--revoke'),
      needles: defaultNeedles(REPO_ROOT),
      ...(l1 ? { extraScan: l1 } : {}),
      signer: async () => {
        const pass = await askHidden(`Senha da chave "${keyId}": `);
        return { keyId, key: loadKeyFile(keysDir, keyId, pass) };
      },
      out,
      packageZip: join(out, `VNbobo-portatil-${version}.zip`),
    });
    const mb = (b: number): string => `${(b / 1e6).toFixed(1)} MB`;
    console.log(`Versão ${version} assinada com "${keyId}" em ${(r.ms / 1000).toFixed(1)} s:`);
    for (const [name, p] of Object.entries(r.parts)) console.log(`  ${name}: ${p.file} ${mb(p.bytes)}`);
    if (r.zip) console.log(`  pacote inteiro: ${r.zip.path} ${mb(r.zip.bytes)} (${r.zip.files} arquivos)`);
    console.log(`Publique ${join(out, version)} nos espelhos e ${join(out, 'novelo-update.json')} (+ .sig) no canal.`);
    return r;
  } finally {
    staged.cleanup();
  }
}

/** A linha de comando (também a do `launcher/package.ts --init-key/--release`, quando o gancho for ligado). */
export async function releaseMain(argv: readonly string[]): Promise<number> {
  try {
    const args = parseArgs(argv);
    if (args.has('--init-key')) await cliInitKey(args);
    else if (args.has('--release')) await cliRelease(args);
    else {
      console.log('Uso: release.ts --init-key [--key-id k1] [--role active|reserve] [--dir <pasta>]');
      console.log('     release.ts --release <versão> --update-url <url> --mirror <url/> [--note "…"] …');
      return 2;
    }
    return 0;
  } catch (e) {
    console.error(e instanceof UpdateError ? e.message : (e as Error).message);
    return 1;
  }
}

if (import.meta.main) process.exitCode = await releaseMain(process.argv.slice(2));
