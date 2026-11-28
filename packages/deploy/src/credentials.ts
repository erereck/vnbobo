/**
 * Cofre de credenciais (F7_DESENHO §5, modelo de ameaça §19). D1 (marco 1, 17/10/2026).
 *
 * - Windows: DPAPI da conta do usuário pela PowerShell 5.1 com o script FIXO do pacote por
 *   `powershell.exe -NoLogo -NoProfile -NonInteractive -EncodedCommand <base64 UTF-16LE>` — NUNCA `-Command -` (a
 *   PowerShell EXECUTA a linha do segredo e a despeja no stderr: medido em 17/10). A entrada padrão leva SÓ dados.
 * - O que GARANTE que o segredo não sai do filho: a entrada padrão nunca é registrada em lugar nenhum, a saída padrão
 *   só vai para a memória deste processo e o stderr é DESCARTADO (nunca volta em mensagem, log ou evento — só o
 *   código de saída). A MÁSCARA é só um reforço contra varredura/eco LITERAL: o segredo vai como
 *   `(segredo XOR máscara)` + a máscara aleatória (hex) na MESMA entrada, e a leitura devolve
 *   `(segredo XOR outra máscara)` — quem lesse o canal inteiro recuperaria o segredo; um script quebrado que ecoa a
 *   entrada não deixa o TEXTO do segredo no stderr, mas a proteção de verdade é o stderr ser descartado
 *   (correção do verificador, 18/10/2026).
 * - Dentro da PowerShell o segredo nunca é parâmetro de cmdlet/função (o Module Logging grava parâmetros): ver os
 *   scripts abaixo.
 * - `spawn` do executável pelo caminho ABSOLUTO (`%SystemRoot%\System32\WindowsPowerShell\v1.0\powershell.exe`, nunca
 *   pelo PATH), `env` explícito e mínimo, `windowsHide`, tempo-limite `DEPLOY_CONFIG.powershellTimeoutMs`; stdout só
 *   para a memória; stderr (CLIXML de progresso/erro na 5.1) é descartado — só o código de saída vira mensagem.
 * - Arquivo `<pasta>\<32 hex do sha256 de account>.dpapi` (o blob DPAPI em hex, que começa pelo cabeçalho
 *   `DEPLOY_CONFIG.dpapiHeaderHex`); metadados (sem segredo) em `<pasta>\accounts.json`. Gravação atômica.
 * - Segredo vazio ou com menos de `DEPLOY_CONFIG.credentialMinLength` caracteres depois de decifrar = erro ("o token
 *   guardado está estragado — conecte de novo"); arquivo adulterado/de outra conta = erro com frase clara.
 * - Em TESTE (`VITEST`/`VNBOBO_TEST` no ambiente do processo OU no `env` passado): `dir` é OBRIGATÓRIA, dentro da
 *   pasta temporária do sistema e fora de `%LOCALAPPDATA%\VNbobo` — o cofre do usuário nunca é tocado por teste.
 * - Fora do Windows (ou sem a PowerShell): `kind: 'session'` — o token só vive na memória (pedido a cada execução).
 */
import { spawn } from 'node:child_process';
import { createHash, randomBytes } from 'node:crypto';
import { existsSync } from 'node:fs';
import { copyFile, mkdir, readdir, readFile, rename, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { isAbsolute, join, relative, resolve } from 'node:path';
import { DEPLOY_CONFIG } from './config.ts';
import { deployError } from './errors.ts';
import { isTestEnvironment } from './guards.ts';
import { isAccountKey } from './publish-file.ts';
import { processRedactor } from './redact.ts';
import type { AccountKey, CredentialMeta, CredentialStore, CredentialStoreKind, Redactor } from './types.ts';

/** Maior segredo aceito (bytes UTF-8): a máscara da leitura tem este tamanho. */
export const MAX_SECRET_BYTES = 1024;

const PS_PRELUDE = "$ProgressPreference = 'SilentlyContinue'; $ErrorActionPreference = 'Stop'";

/*
 * Os dois scripts NUNCA passam o segredo — nem a entrada mascarada, nem a máscara — como PARÂMETRO de cmdlet ou de
 * função: o Module Logging da PowerShell (evento 4103, `ParameterBinding`), se uma política o ligar, grava o valor
 * de cada parâmetro. O hex vira bytes por métodos do .NET dentro de um laço (sem função: `H`/`h` é atalho do
 * Get-History — medido), a SecureString é montada caractere a caractere (`AppendChar`) e só a SecureString (objeto,
 * que o log mostra pelo tipo) ou o blob DPAPI cifrado passam por cmdlet. O texto dos scripts (Script Block Logging,
 * 4104) não tem segredo. `test/credentials.test.ts` prova com `Trace-Command -Name ParameterBinding`.
 */

/** Script FIXO de gravar: entrada = `hex(segredo XOR máscara)` + `hex(máscara)`; saída = o blob DPAPI (hex). */
export const DPAPI_PROTECT_SCRIPT = [
  PS_PRELUDE,
  '$m = [Console]::In.ReadLine(); $k = [Console]::In.ReadLine()',
  'if ([string]::IsNullOrEmpty($m) -or [string]::IsNullOrEmpty($k)) { exit 3 }',
  'if (($m.Length % 2) -ne 0 -or $k.Length -lt $m.Length) { exit 4 }',
  '$n = $m.Length / 2',
  '$mb = New-Object byte[] $n',
  'for ($i = 0; $i -lt $n; $i++) {',
  '  $mb[$i] = [Convert]::ToByte($m.Substring(2 * $i, 2), 16) -bxor [Convert]::ToByte($k.Substring(2 * $i, 2), 16)',
  '}',
  '$cs = [Text.Encoding]::UTF8.GetChars($mb)',
  '[Array]::Clear($mb, 0, $mb.Length)',
  '$x = New-Object Security.SecureString',
  'foreach ($ch in $cs) { $x.AppendChar($ch) }',
  '[Array]::Clear($cs, 0, $cs.Length)',
  '$x.MakeReadOnly()',
  '[Console]::Out.Write((ConvertFrom-SecureString -SecureString $x))',
].join('\n');

/** Script FIXO de ler: entrada = o blob DPAPI (hex) + `hex(máscara)`; saída = `hex(segredo XOR máscara)`. */
export const DPAPI_UNPROTECT_SCRIPT = [
  PS_PRELUDE,
  '$c = [Console]::In.ReadLine(); $k = [Console]::In.ReadLine()',
  'if ([string]::IsNullOrEmpty($c) -or [string]::IsNullOrEmpty($k)) { exit 3 }',
  '$x = ConvertTo-SecureString -String $c',
  '$p = [Runtime.InteropServices.Marshal]::SecureStringToBSTR($x)',
  'try { $sb = [Text.Encoding]::UTF8.GetBytes([Runtime.InteropServices.Marshal]::PtrToStringBSTR($p)) }',
  'finally { [Runtime.InteropServices.Marshal]::ZeroFreeBSTR($p) }',
  'if (($k.Length / 2) -lt $sb.Length) { exit 4 }',
  'for ($i = 0; $i -lt $sb.Length; $i++) { $sb[$i] = $sb[$i] -bxor [Convert]::ToByte($k.Substring(2 * $i, 2), 16) }',
  "[Console]::Out.Write(([BitConverter]::ToString($sb) -replace '-', ''))",
].join('\n');

/** O que um processo filho recebeu e devolveu (CRU) — só para o canário dos testes (`observeChild`). */
export interface ChildRecord {
  readonly argv: readonly string[];
  readonly env: Readonly<Record<string, string>>;
  readonly stdout: string;
  readonly stderr: string;
  readonly code: number | null;
}

export interface CredentialStoreOptions {
  /** Todo segredo lido/gravado entra nele na hora (e a saída dos filhos passa por ele). */
  readonly redactor: Redactor;
  /**
   * Pasta do cofre. Padrão: `%LOCALAPPDATA%\VNbobo\credentials`. Em TESTE é OBRIGATÓRIA, dentro da pasta temporária
   * do sistema e fora de `%LOCALAPPDATA%\VNbobo` (e da antiga `%LOCALAPPDATA%\Novelo`).
   */
  readonly dir?: string;
  /**
   * W19 (rename): a pasta do cofre de ANTES (`%LOCALAPPDATA%\Novelo\credentials`, padrão quando `dir` é o padrão).
   * Enquanto o cofre novo não tem nenhuma conta (`accounts.json`), as contas do antigo são COPIADAS para ele na 1ª
   * operação — o arquivo DPAPI é da conta do Windows, não da pasta: o token guardado continua abrindo. A antiga
   * nunca é alterada (um VNbobo de antes, aberto pela "Voltar à versão anterior", continua achando os tokens dele).
   * Em TESTE, as mesmas guardas da `dir`.
   */
  readonly legacyDir?: string;
  /** Ambiente lido para a guarda de teste e para achar `%LOCALAPPDATA%` (padrão: `process.env`). */
  readonly env?: Readonly<Record<string, string | undefined>>;
  /** Só em TESTE (recusado fora): troca os scripts fixos — o caso "script quebrado" do canário. */
  readonly testScripts?: { readonly protect?: string; readonly unprotect?: string };
  /** Só em TESTE (recusado fora): recebe argv, ambiente, stdout e stderr CRUS de cada filho (para o canário). */
  readonly observeChild?: (child: ChildRecord) => void;
  /** Plataforma (padrão `process.platform`): fora do Windows o cofre é `session`. */
  readonly platform?: string;
}

const accountFile = (account: AccountKey): string =>
  `${createHash('sha256').update(account).digest('hex').slice(0, 32)}.dpapi`;

const META_FILE = 'accounts.json';

/** Pasta do cofre em `%LOCALAPPDATA%`. */
export const VAULT_ROOT = 'VNbobo';
/** W19 (rename): a pasta de antes de 24/10/2026, quando o VNbobo se chamava Novelo (só LIDA, uma vez). */
export const LEGACY_VAULT_ROOT = 'Novelo';

function within(path: string, dir: string): boolean {
  const rel = relative(resolve(dir), resolve(path));
  return rel === '' || (!rel.startsWith('..') && !isAbsolute(rel));
}

function withinCI(path: string, dir: string): boolean {
  return within(path.toLowerCase(), dir.toLowerCase());
}

/** Ambiente mínimo e EXPLÍCITO da PowerShell (nada herdado: nenhuma variável com token chega ao filho). */
export function powershellEnv(env: Readonly<Record<string, string | undefined>>): Record<string, string> {
  const root = env.SystemRoot ?? env.SYSTEMROOT ?? env.windir ?? 'C:\\Windows';
  const out: Record<string, string> = {
    SystemRoot: root,
    windir: root,
    PATH: [join(root, 'System32'), root, join(root, 'System32', 'WindowsPowerShell', 'v1.0')].join(';'),
  };
  for (const k of ['TEMP', 'TMP', 'USERPROFILE', 'LOCALAPPDATA', 'APPDATA'] as const) {
    const v = env[k];
    if (v) out[k] = v;
  }
  return out;
}

export const powershellExe = (env: Readonly<Record<string, string | undefined>>): string =>
  join(
    env.SystemRoot ?? env.SYSTEMROOT ?? env.windir ?? 'C:\\Windows',
    'System32',
    'WindowsPowerShell',
    'v1.0',
    'powershell.exe',
  );

function xor(data: Uint8Array, mask: Uint8Array): Buffer {
  const out = Buffer.alloc(data.length);
  for (let i = 0; i < data.length; i++) out[i] = (data[i] ?? 0) ^ (mask[i] ?? 0);
  return out;
}

function checkSecret(redactor: Redactor, secret: unknown): string {
  if (typeof secret !== 'string')
    throw deployError(redactor, 'vault.invalid', 'O token precisa ser um texto.', 'Cole o token de novo.');
  redactor.add(secret);
  if (/[\u0000-\u0020\u007f]/.test(secret))
    throw deployError(
      redactor,
      'vault.invalid',
      'O token colado tem espaço, quebra de linha ou caractere invisível.',
      'Copie o token de novo direto do site e cole sem espaços.',
    );
  if (secret.length < DEPLOY_CONFIG.credentialMinLength)
    throw deployError(
      redactor,
      'vault.invalid',
      `O token é curto demais (menos de ${DEPLOY_CONFIG.credentialMinLength} caracteres).`,
      'Copie o token inteiro e cole de novo.',
    );
  if (Buffer.byteLength(secret, 'utf8') > MAX_SECRET_BYTES)
    throw deployError(redactor, 'vault.invalid', 'O texto colado é longo demais para um token.', 'Cole só o token.');
  return secret;
}

function checkAccount(redactor: Redactor, account: string): AccountKey {
  if (!isAccountKey(account))
    throw deployError(
      redactor,
      'vault.account',
      'Conta de publicação inválida.',
      'Conecte a conta de novo pela página Contas de publicação.',
    );
  return account;
}

/** Fila: uma operação do cofre por vez (gravações de metadados nunca se atropelam). */
function serial(): <T>(fn: () => Promise<T>) => Promise<T> {
  let tail: Promise<unknown> = Promise.resolve();
  return <T>(fn: () => Promise<T>): Promise<T> => {
    const run = tail.then(fn, fn);
    tail = run.catch(() => undefined);
    return run;
  };
}

/** Cofre só na memória (`memory` nos testes de unidade; `session` onde não há DPAPI). */
function inMemoryStore(kind: CredentialStoreKind, redactor: Redactor): CredentialStore {
  const items = new Map<AccountKey, { secret: string; meta: CredentialMeta }>();
  return {
    kind,
    async save(account, secret, meta) {
      const s = checkSecret(redactor, secret);
      const a = checkAccount(redactor, account);
      items.set(a, { secret: s, meta: { ...meta, account: a } });
    },
    async read(account) {
      const it = items.get(checkAccount(redactor, account));
      if (!it) return null;
      redactor.add(it.secret);
      return it.secret;
    },
    async forget(account) {
      return items.delete(checkAccount(redactor, account));
    },
    async list() {
      return [...items.values()].map((i) => i.meta);
    },
  };
}

/** Cofre só na memória (testes de unidade). */
export function memoryStore(redactor?: Redactor): CredentialStore {
  return inMemoryStore('memory', redactor ?? processRedactor());
}

/** O cofre do PC (DPAPI no Windows; `session` onde não houver). */
export function createCredentialStore(options: CredentialStoreOptions): CredentialStore {
  const { redactor } = options;
  const env = options.env ?? process.env;
  const testing = isTestEnvironment(process.env) || isTestEnvironment(env);
  if (!testing && (options.testScripts || options.observeChild))
    throw deployError(
      redactor,
      'vault.testOnly',
      'Opção de teste do cofre usada fora de um teste.',
      'Remova testScripts/observeChild: elas só valem com VITEST ou VNBOBO_TEST.',
    );
  const localAppData = env.LOCALAPPDATA;
  const realRoot = localAppData ? join(localAppData, VAULT_ROOT) : null;
  // W19 (rename): a pasta do cofre de antes de 24/10/2026 (o VNbobo se chamava Novelo)
  const legacyRoot = localAppData ? join(localAppData, LEGACY_VAULT_ROOT) : null;
  const realRoots = [realRoot, legacyRoot].filter((r): r is string => r !== null);
  if (testing) {
    if (!options.dir)
      throw deployError(
        redactor,
        'vault.testRefused',
        'Em teste o cofre real do usuário é recusado: passe uma pasta temporária.',
        'Use createCredentialStore({ dir: mkdtemp(...) }) ou memoryStore().',
      );
    for (const d of [options.dir, options.legacyDir].filter((x): x is string => x !== undefined))
      if (!within(d, tmpdir()) || realRoots.some((r) => withinCI(d, r)))
        throw deployError(
          redactor,
          'vault.testRefused',
          'Em teste o cofre só aceita uma pasta dentro da pasta temporária do sistema (nunca a do VNbobo).',
          'Crie a pasta com mkdtemp(join(tmpdir(), ...)).',
        );
  }
  const platform = options.platform ?? process.platform;
  const exe = powershellExe(env);
  if (platform !== 'win32' || !existsSync(exe)) return inMemoryStore('session', redactor);
  const dir = options.dir ?? (realRoot ? join(realRoot, 'credentials') : null);
  if (!dir) return inMemoryStore('session', redactor);
  const legacyDir =
    options.legacyDir ?? (options.dir === undefined && legacyRoot ? join(legacyRoot, 'credentials') : undefined);
  const childEnv = powershellEnv(env);
  const scripts = {
    protect: options.testScripts?.protect ?? DPAPI_PROTECT_SCRIPT,
    unprotect: options.testScripts?.unprotect ?? DPAPI_UNPROTECT_SCRIPT,
  };
  const queue = serial();

  const runPs = (script: string, input: string): Promise<{ code: number | null; stdout: string }> =>
    new Promise((done, fail) => {
      const argv = [
        '-NoLogo',
        '-NoProfile',
        '-NonInteractive',
        '-EncodedCommand',
        Buffer.from(script, 'utf16le').toString('base64'),
      ];
      const child = spawn(exe, argv, { env: childEnv, windowsHide: true, stdio: ['pipe', 'pipe', 'pipe'] });
      const out: Buffer[] = [];
      const err: Buffer[] = [];
      let timedOut = false;
      const timer = setTimeout(() => {
        timedOut = true;
        child.kill();
      }, DEPLOY_CONFIG.powershellTimeoutMs);
      child.stdout.on('data', (d: Buffer) => out.push(d));
      child.stderr.on('data', (d: Buffer) => err.push(d));
      child.on('error', (e) => {
        clearTimeout(timer);
        fail(
          deployError(
            redactor,
            'vault.unavailable',
            `O Windows não abriu a PowerShell (${e.message}).`,
            'Tente de novo.',
          ),
        );
      });
      child.on('close', (code) => {
        clearTimeout(timer);
        const stdout = Buffer.concat(out).toString('utf8');
        // stderr (CLIXML da 5.1) passa pelo redator e é DESCARTADO: nenhuma saída de filho volta crua
        const stderr = Buffer.concat(err).toString('utf8');
        redactor.redact(stderr);
        options.observeChild?.({ argv: [exe, ...argv], env: childEnv, stdout, stderr, code });
        if (timedOut)
          fail(
            deployError(
              redactor,
              'vault.timeout',
              'O Windows demorou demais para abrir o cofre.',
              'Tente de novo em alguns segundos.',
            ),
          );
        else done({ code, stdout });
      });
      child.stdin.on('error', () => undefined);
      child.stdin.end(input);
    });

  const metaPath = join(dir, META_FILE);
  const readMeta = async (): Promise<CredentialMeta[]> => {
    if (!existsSync(metaPath)) return [];
    try {
      const j = JSON.parse(await readFile(metaPath, 'utf8')) as { accounts?: unknown };
      return Array.isArray(j.accounts)
        ? (j.accounts as CredentialMeta[]).filter((m) => typeof m?.account === 'string' && isAccountKey(m.account))
        : [];
    } catch {
      return [];
    }
  };
  const writeAtomic = async (path: string, text: string): Promise<void> => {
    const tmp = `${path}.${randomBytes(6).toString('hex')}.tmp`;
    await writeFile(tmp, text, 'utf8');
    await rename(tmp, path);
  };
  // W19 (rename): as contas do cofre de ANTES — copiadas uma vez, enquanto o novo não tem `accounts.json` (o arquivo
  // DPAPI é da conta do Windows, não da pasta). A antiga não é alterada.
  let migrated = false;
  const migrateLegacy = async (): Promise<void> => {
    if (migrated) return;
    migrated = true;
    if (!legacyDir || existsSync(metaPath)) return;
    const legacyMeta = join(legacyDir, META_FILE);
    if (!existsSync(legacyMeta)) return;
    try {
      await mkdir(dir, { recursive: true });
      for (const name of await readdir(legacyDir))
        if (/^[0-9a-f]{32}\.dpapi$/.test(name) && !existsSync(join(dir, name)))
          await copyFile(join(legacyDir, name), join(dir, name));
      // por ÚLTIMO: com ele no lugar a cópia não se repete (uma cópia interrompida recomeça na próxima operação)
      await writeAtomic(metaPath, await readFile(legacyMeta, 'utf8'));
    } catch {
      migrated = false;
    }
  };
  const writeMeta = async (list: CredentialMeta[]): Promise<void> => {
    const sorted = [...list].sort((a, b) => (a.account < b.account ? -1 : a.account > b.account ? 1 : 0));
    await writeAtomic(metaPath, `${JSON.stringify({ version: 1, accounts: sorted }, null, 2)}\n`);
  };

  return {
    kind: 'dpapi',
    save: (account, secret, meta) =>
      queue(async () => {
        await migrateLegacy();
        const s = checkSecret(redactor, secret);
        const a = checkAccount(redactor, account);
        const plain = Buffer.from(s, 'utf8');
        const mask = randomBytes(Math.max(64, plain.length));
        const masked = xor(plain, mask);
        plain.fill(0);
        const r = await runPs(scripts.protect, `${masked.toString('hex')}\n${mask.toString('hex')}\n`);
        const blob = r.stdout.trim().toLowerCase();
        if (r.code !== 0 || !/^[0-9a-f]+$/.test(blob) || !blob.startsWith(DEPLOY_CONFIG.dpapiHeaderHex))
          throw deployError(
            redactor,
            'vault.writeFailed',
            `O Windows não conseguiu guardar o token (código ${r.code ?? 'sem código'}).`,
            'Tente de novo; se continuar, o VNbobo pede o token a cada publicação.',
          );
        await mkdir(dir, { recursive: true });
        await writeAtomic(join(dir, accountFile(a)), blob);
        const list = (await readMeta()).filter((m) => m.account !== a);
        list.push({ ...meta, account: a });
        await writeMeta(list);
      }),
    read: (account) =>
      queue(async () => {
        await migrateLegacy();
        const a = checkAccount(redactor, account);
        const file = join(dir, accountFile(a));
        if (!existsSync(file)) return null;
        const blob = (await readFile(file, 'utf8')).trim();
        const corrupt = (): never => {
          throw deployError(
            redactor,
            'vault.corrupt',
            'O token guardado está estragado (o arquivo do cofre foi alterado).',
            'Conecte a conta de novo (Contas de publicação).',
          );
        };
        if (!/^[0-9a-f]+$/.test(blob) || blob.length % 2 || !blob.startsWith(DEPLOY_CONFIG.dpapiHeaderHex)) corrupt();
        const mask = randomBytes(MAX_SECRET_BYTES);
        const r = await runPs(scripts.unprotect, `${blob}\n${mask.toString('hex')}\n`);
        const hex = r.stdout.trim();
        if (r.code !== 0 || !/^[0-9A-Fa-f]*$/.test(hex))
          throw deployError(
            redactor,
            'vault.unreadable',
            'Não foi possível abrir o token guardado: o arquivo do cofre foi alterado ou é de outra conta do Windows.',
            'Conecte a conta de novo (Contas de publicação).',
          );
        const plain = xor(Buffer.from(hex, 'hex'), mask);
        const secret = plain.toString('utf8');
        plain.fill(0);
        if (secret.length < DEPLOY_CONFIG.credentialMinLength) corrupt();
        redactor.add(secret);
        return secret;
      }),
    forget: (account) =>
      queue(async () => {
        await migrateLegacy();
        const a = checkAccount(redactor, account);
        const file = join(dir, accountFile(a));
        const had = existsSync(file);
        await rm(file, { force: true });
        const list = await readMeta();
        const rest = list.filter((m) => m.account !== a);
        if (rest.length !== list.length) await writeMeta(rest);
        return had || rest.length !== list.length;
      }),
    list: () =>
      queue(async () => {
        await migrateLegacy();
        return readMeta();
      }),
  };
}
