/**
 * Chaves de ASSINATURA das versões do VNbobo (F7, U1 — docs/F7_DESENHO.md §12; PLANO_F7 §6.1): criadas SÓ por
 * quem publica o VNbobo, com comando explícito (`node packages/editor/launcher/release.ts --init-key`), em
 * PKCS#8 cifrado com SENHA, numa pasta FORA do repositório (padrão `%LOCALAPPDATA%\VNbobo\signing\`). A RESERVA
 * (`--role reserve`) vai depois para um meio offline (pendrive, papel) — fica só o `.pub.json` dela.
 *
 * Guardas (testadas): nunca sob a raiz do repositório (nem em `local/`, nem por outro nome do mesmo caminho);
 * nunca sobrescreve uma chave; senha mínima; em teste (`VITEST`/`VNBOBO_TEST`) a pasta REAL é recusada (os testes
 * usam um par efêmero em pasta temporária). Nenhum agente cria, lê ou usa a chave de verdade.
 */
import { existsSync, mkdirSync, readdirSync, readFileSync, realpathSync, writeFileSync } from 'node:fs';
import { homedir } from 'node:os';
import { dirname, join, parse, resolve, sep } from 'node:path';
import { isTestEnvironment, KEY_ID_RE } from './config.ts';
import { UpdateError } from './errors.ts';
import type { KeyRole, TrustedKey } from './manifest.ts';
import { generateSigningKey, loadSigningKey, PUBLIC_X_RE, type GeneratedKey } from './sign.ts';
import type { KeyObject } from 'node:crypto';

/** As pastas das chaves em `%LOCALAPPDATA%`: a de agora e a de ANTES do rename (W19 — o VNbobo se chamava Novelo). */
export function keysDirs(env: NodeJS.ProcessEnv = process.env): { now: string; before: string } {
  const local = env['LOCALAPPDATA'] ?? join(homedir(), 'AppData', 'Local');
  return { now: join(local, 'VNbobo', 'signing'), before: join(local, 'Novelo', 'signing') };
}

/**
 * Pasta padrão das chaves (fora do repositório e do pacote): `%LOCALAPPDATA%\VNbobo\signing`. W19 (rename): sem ela e
 * COM a de antes (`%LOCALAPPDATA%\Novelo\signing`), é a de antes — as chaves de quem publica nunca mudam de lugar
 * sozinhas (a ativa e a pública da reserva continuam valendo, e as versões novas continuam assinadas por elas).
 */
export function defaultKeysDir(
  env: NodeJS.ProcessEnv = process.env,
  exists: (path: string) => boolean = existsSync,
): string {
  const { now, before } = keysDirs(env);
  return !exists(now) && exists(before) ? before : now;
}

/** Caminho real (o maior antepassado que existe, resolvido) — pega junção/atalho e maiúsculas. */
function realish(p: string): string {
  let cur = resolve(p);
  const tail: string[] = [];
  while (!existsSync(cur)) {
    const up = dirname(cur);
    if (up === cur) break;
    tail.unshift(parse(cur).base);
    cur = up;
  }
  let base = cur;
  try {
    base = realpathSync.native(cur);
  } catch {
    // fica o resolvido
  }
  return join(base, ...tail);
}

/** `p` está dentro de `root` (ou é ela)? Sem diferenciar maiúsculas no Windows. */
export function isInside(p: string, root: string): boolean {
  const norm = (x: string): string => {
    const r = realish(x);
    return process.platform === 'win32' ? r.toLowerCase() : r;
  };
  const a = norm(p);
  const b = norm(root).replace(/[\\/]+$/, '');
  return a === b || a.startsWith(b + sep);
}

export interface InitKeyOptions {
  readonly dir: string;
  readonly keyId: string;
  readonly role: KeyRole;
  readonly passphrase: string;
  /** Raiz do repositório (recusada como destino). */
  readonly repoRoot: string;
  readonly env?: NodeJS.ProcessEnv;
}

export interface InitKeyResult {
  readonly privateFile: string;
  readonly publicFile: string;
  readonly key: TrustedKey;
}

/** Cria o par (só quem publica, pelo `--init-key`). */
export function initKey(opts: InitKeyOptions): InitKeyResult {
  const env = opts.env ?? process.env;
  if (!KEY_ID_RE.test(opts.keyId)) throw new UpdateError('key', 'Nome de chave inválido (use k1, k2…).');
  if (isInside(opts.dir, opts.repoRoot))
    throw new UpdateError(
      'key',
      'A chave de assinatura NUNCA fica dentro do repositório (nem em local/): use a pasta padrão ou outra fora dele.',
    );
  const real = keysDirs(env);
  if (isTestEnvironment(env) && (isInside(opts.dir, real.now) || isInside(opts.dir, real.before)))
    throw new UpdateError('key', 'Em teste, a pasta real das chaves é recusada (use uma pasta temporária).');
  const privateFile = join(opts.dir, `${opts.keyId}.pem`);
  const publicFile = join(opts.dir, `${opts.keyId}.pub.json`);
  if (existsSync(privateFile) || existsSync(publicFile))
    throw new UpdateError('key', `Já existe uma chave "${opts.keyId}" nessa pasta — nada foi sobrescrito.`);
  const gen: GeneratedKey = generateSigningKey(opts.passphrase);
  mkdirSync(opts.dir, { recursive: true });
  writeFileSync(privateFile, gen.privatePem, { flag: 'wx', mode: 0o600 });
  const key: TrustedKey = { id: opts.keyId, role: opts.role, x: gen.x };
  writeFileSync(publicFile, `${JSON.stringify({ ...key, createdAt: new Date().toISOString() }, null, 2)}\n`, {
    flag: 'wx',
  });
  return { privateFile, publicFile, key };
}

/** As chaves PÚBLICAS da pasta (`*.pub.json`) — o que cada versão embute. */
export function readPublicKeys(dir: string): TrustedKey[] {
  let names: string[];
  try {
    names = readdirSync(dir)
      .filter((n) => n.endsWith('.pub.json'))
      .sort();
  } catch {
    return [];
  }
  const out: TrustedKey[] = [];
  for (const n of names) {
    try {
      const j = JSON.parse(readFileSync(join(dir, n), 'utf8')) as Partial<TrustedKey>;
      if (
        typeof j.id === 'string' &&
        KEY_ID_RE.test(j.id) &&
        (j.role === 'active' || j.role === 'reserve') &&
        typeof j.x === 'string' &&
        PUBLIC_X_RE.test(j.x)
      )
        out.push({ id: j.id, role: j.role, x: j.x });
    } catch {
      // arquivo estranho: fora
    }
  }
  return out;
}

/** Abre a chave privada `<keyId>.pem` (nunca cria: sem o arquivo = erro). */
export function loadKeyFile(dir: string, keyId: string, passphrase: string): KeyObject {
  const file = join(dir, `${keyId}.pem`);
  if (!existsSync(file))
    throw new UpdateError(
      'key',
      `Não achei a chave "${keyId}" em ${dir}. Crie com --init-key (só você) — o --release nunca cria chave.`,
    );
  return loadSigningKey(readFileSync(file, 'utf8'), passphrase);
}
