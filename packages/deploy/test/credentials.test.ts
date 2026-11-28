/**
 * Cofre de credenciais (F7_DESENHO §5; critério D1 (c)): memória, `session` fora do Windows e o DPAPI REAL do Windows
 * com SEGREDO SINTÉTICO numa pasta temporária (a guarda de teste recusa a pasta do usuário) — cabeçalho DPAPI, nada do
 * valor no arquivo, ida e volta exata, arquivo adulterado com frase clara, e o CANÁRIO em argv, ambiente, stdout e
 * stderr de cada PowerShell — inclusive com o script QUEBRADO que ecoa a entrada no stderr.
 */
import { readFileSync, writeFileSync, readdirSync, existsSync, rmSync } from 'node:fs';
import { join } from 'node:path';
import { afterAll, describe, expect, it, vi } from 'vitest';
import { DEPLOY_CONFIG } from '../src/config.ts';
import {
  createCredentialStore,
  DPAPI_PROTECT_SCRIPT,
  DPAPI_UNPROTECT_SCRIPT,
  memoryStore,
  powershellEnv,
  type ChildRecord,
} from '../src/credentials.ts';
import { DeployError } from '../src/errors.ts';
import { createRedactor } from '../src/redact.ts';
import type { AccountKey, CredentialMeta } from '../src/types.ts';
import {
  CANARY_OPAQUE,
  CANARY_SECRETS,
  CANARY_TOKEN,
  findCanary,
  findCanaryFragments,
  scanChildForCanary,
  scanTreeForCanary,
} from '../testing/index.ts';
import { cleanTemps, recordMeasure, tempDir } from './helpers.ts';

// máquina compartilhada (servidores locais, git e PowerShell de verdade): 5 s é pouco com tudo em paralelo
vi.setConfig({ testTimeout: 90_000 });

afterAll(cleanTemps);

const ACCOUNT: AccountKey = 'github:fulano-teste/jogo-teste';
const meta = (account: AccountKey = ACCOUNT): CredentialMeta => ({
  account,
  host: 'github',
  login: 'fulano-teste',
  last4: CANARY_TOKEN.slice(-4),
  expiresAt: null,
  scopesOk: true,
  problems: [],
  savedAt: '2026-10-17T12:00:00.000Z',
});

describe('memoryStore', () => {
  it('grava, lê, lista (sem segredo), esquece; o valor entra no redator', async () => {
    const r = createRedactor({ isolated: true });
    const s = memoryStore(r);
    expect(s.kind).toBe('memory');
    await s.save(ACCOUNT, CANARY_TOKEN, meta());
    expect(r.redact(CANARY_TOKEN)).toBe('[token]');
    expect(await s.read(ACCOUNT)).toBe(CANARY_TOKEN);
    expect(JSON.stringify(await s.list())).not.toContain(CANARY_TOKEN);
    expect(await s.forget(ACCOUNT)).toBe(true);
    expect(await s.read(ACCOUNT)).toBeNull();
    expect(await s.forget(ACCOUNT)).toBe(false);
  });

  it('recusa token curto, com espaço/quebra de linha, e conta fora da regex', async () => {
    const s = memoryStore(createRedactor({ isolated: true }));
    for (const bad of ['curto', `${CANARY_TOKEN}\n`, `abc ${CANARY_TOKEN}`]) {
      const e = await s.save(ACCOUNT, bad, meta()).catch((x: unknown) => x);
      expect(e, JSON.stringify(bad)).toBeInstanceOf(DeployError);
      expect((e as DeployError).code).toBe('vault.invalid');
      expect(findCanary((e as DeployError).message)).toEqual([]);
    }
    const e = await s.save('github:../x' as AccountKey, CANARY_TOKEN, meta()).catch((x: unknown) => x);
    expect((e as DeployError).code).toBe('vault.account');
  });
});

describe('guardas do cofre em teste', () => {
  it('fora do Windows (ou sem PowerShell) o cofre é "session" (só memória)', () => {
    const s = createCredentialStore({ redactor: createRedactor(), dir: tempDir(), platform: 'linux' });
    expect(s.kind).toBe('session');
  });

  it('pasta dentro de %LOCALAPPDATA%\\VNbobo é recusada mesmo sendo temporária', () => {
    const fakeLocal = tempDir();
    const e = (() => {
      try {
        createCredentialStore({
          redactor: createRedactor(),
          dir: join(fakeLocal, 'VNbobo', 'credentials'),
          env: { ...process.env, LOCALAPPDATA: fakeLocal },
        });
      } catch (x) {
        return x;
      }
      return null;
    })();
    expect((e as DeployError).code).toBe('vault.testRefused');
  });

  // W19 (rename): a pasta de ANTES (%LOCALAPPDATA%\Novelo) também é do usuário — recusada em teste, como `dir` ou
  // como `legacyDir`
  it('pasta (ou pasta antiga) dentro de %LOCALAPPDATA%\\Novelo é recusada mesmo sendo temporária', () => {
    const fakeLocal = tempDir();
    const env = { ...process.env, LOCALAPPDATA: fakeLocal };
    const codeOf = (opts: { dir: string; legacyDir?: string }): string | null => {
      try {
        createCredentialStore({ redactor: createRedactor(), env, ...opts });
      } catch (x) {
        return (x as DeployError).code;
      }
      return null;
    };
    expect(codeOf({ dir: join(fakeLocal, 'Novelo', 'credentials') })).toBe('vault.testRefused');
    expect(codeOf({ dir: tempDir(), legacyDir: join(fakeLocal, 'Novelo', 'credentials') })).toBe('vault.testRefused');
    expect(codeOf({ dir: tempDir(), legacyDir: tempDir() })).toBeNull();
  });
});

describe.skipIf(process.platform !== 'win32')('DPAPI REAL do Windows (segredo SINTÉTICO, pasta temporária)', () => {
  const children: ChildRecord[] = [];
  const observeChild = (c: ChildRecord): void => void children.push(c);

  it('cabeçalho DPAPI, nada do valor no arquivo, ida e volta exata, canário limpo em argv/ambiente/stdout/stderr', async () => {
    const dir = tempDir('vnbobo-cofre-');
    const r = createRedactor({ isolated: true });
    const store = createCredentialStore({ redactor: r, dir, observeChild });
    expect(store.kind).toBe('dpapi');
    const t0 = performance.now();
    await store.save(ACCOUNT, CANARY_TOKEN, meta());
    const saveMs = performance.now() - t0;
    const files = readdirSync(dir);
    const blobFile = files.find((f) => f.endsWith('.dpapi')) as string;
    expect(blobFile).toMatch(/^[0-9a-f]{32}\.dpapi$/);
    const blob = readFileSync(join(dir, blobFile), 'utf8');
    expect(blob.startsWith(DEPLOY_CONFIG.dpapiHeaderHex)).toBe(true);
    expect(blob.length).toBeGreaterThan(500);
    expect(scanTreeForCanary(dir)).toEqual([]);
    expect(readFileSync(join(dir, 'accounts.json'), 'utf8')).not.toContain(CANARY_TOKEN.slice(0, -4));
    const t1 = performance.now();
    expect(await store.read(ACCOUNT)).toBe(CANARY_TOKEN);
    const readMs = performance.now() - t1;
    expect((await store.list()).map((m) => m.account)).toEqual([ACCOUNT]);
    // o opaco também (sem prefixo conhecido)
    const other: AccountKey = 'vercel:fulano-teste';
    await store.save(other, CANARY_OPAQUE, meta(other));
    expect(await store.read(other)).toBe(CANARY_OPAQUE);
    expect(scanTreeForCanary(dir)).toEqual([]);
    // canário em TODO filho: argv (o script fixo em -EncodedCommand), ambiente mínimo, stdout, stderr
    expect(children.length).toBe(4);
    for (const c of children) {
      expect(
        scanChildForCanary({ argv: c.argv, env: c.env, stdout: c.stdout, stderr: c.stderr }, CANARY_SECRETS),
      ).toEqual([]);
      expect(c.argv).toContain('-EncodedCommand');
      expect(c.argv).not.toContain('-Command');
      expect(Object.keys(c.env).sort()).toEqual(Object.keys(powershellEnv(process.env)).sort());
      expect(c.env).not.toHaveProperty('VITEST');
    }
    const scripts = children.map((c) => Buffer.from(c.argv.at(-1) as string, 'base64').toString('utf16le'));
    expect(new Set(scripts)).toEqual(new Set([DPAPI_PROTECT_SCRIPT, DPAPI_UNPROTECT_SCRIPT]));
    expect(await store.forget(ACCOUNT)).toBe(true);
    expect(await store.read(ACCOUNT)).toBeNull();
    expect(saveMs + readMs).toBeLessThan(2 * DEPLOY_CONFIG.powershellTimeoutMs);
    recordMeasure('dpapi', { saveMs: Math.round(saveMs), readMs: Math.round(readMs), blobHex: blob.length });
  }, 60_000);

  // W19 (rename): o token guardado pelo cofre de ANTES (%LOCALAPPDATA%\Novelo\credentials) continua abrindo no novo
  it('W19: as contas do cofre ANTIGO são copiadas na 1ª operação e o token abre; o antigo não muda', async () => {
    const legacy = tempDir('vnbobo-cofre-antigo-');
    const now = join(tempDir('vnbobo-cofre-novo-'), 'credentials');
    const old = createCredentialStore({ redactor: createRedactor({ isolated: true }), dir: legacy });
    await old.save(ACCOUNT, CANARY_TOKEN, meta());
    const before = readdirSync(legacy).sort();
    const beforeBytes = before.map((f) => readFileSync(join(legacy, f), 'utf8'));
    const r = createRedactor({ isolated: true });
    const store = createCredentialStore({ redactor: r, dir: now, legacyDir: legacy });
    expect((await store.list()).map((m) => m.account)).toEqual([ACCOUNT]);
    expect(await store.read(ACCOUNT)).toBe(CANARY_TOKEN);
    expect(readdirSync(now).sort()).toEqual(before);
    expect(scanTreeForCanary(now)).toEqual([]);
    // esquecer no novo não mexe no antigo, e a cópia não se repete
    expect(await store.forget(ACCOUNT)).toBe(true);
    expect(await createCredentialStore({ redactor: r, dir: now, legacyDir: legacy }).read(ACCOUNT)).toBeNull();
    expect(readdirSync(legacy).sort()).toEqual(before);
    expect(before.map((f) => readFileSync(join(legacy, f), 'utf8'))).toEqual(beforeBytes);
    expect(await old.read(ACCOUNT)).toBe(CANARY_TOKEN);
  }, 60_000);

  it('arquivo adulterado → frase clara (sem o valor); arquivo que não é hex → "estragado"', async () => {
    const dir = tempDir('vnbobo-cofre-');
    const store = createCredentialStore({ redactor: createRedactor({ isolated: true }), dir });
    await store.save(ACCOUNT, CANARY_TOKEN, meta());
    const file = join(dir, readdirSync(dir).find((f) => f.endsWith('.dpapi')) as string);
    const blob = readFileSync(file, 'utf8');
    const pos = blob.length - 40;
    writeFileSync(file, blob.slice(0, pos) + (blob[pos] === '0' ? '1' : '0') + blob.slice(pos + 1));
    const e1 = await store.read(ACCOUNT).catch((x: unknown) => x);
    expect((e1 as DeployError).code).toBe('vault.unreadable');
    expect((e1 as DeployError).message).toMatch(/alterado ou é de outra conta do Windows/);
    writeFileSync(file, 'isto não é um blob');
    const e2 = await store.read(ACCOUNT).catch((x: unknown) => x);
    expect((e2 as DeployError).code).toBe('vault.corrupt');
    expect(findCanary(`${(e1 as Error).message}${(e2 as Error).message}`)).toEqual([]);
  }, 60_000);

  it('nenhum PARÂMETRO de cmdlet carrega o segredo (Trace-Command ParameterBinding = o que o Module Logging grava); controle positivo com o -AsPlainText antigo', async () => {
    const dir = tempDir('vnbobo-cofre-');
    const traceDir = tempDir('vnbobo-rastro-');
    const traced = (script: string, name: string): string =>
      `Trace-Command -Name ParameterBinding -FilePath '${join(traceDir, name)}' -Expression {\n${script}\n}`;
    const read = (name: string): string => readFileSync(join(traceDir, name), 'utf8');
    const store = createCredentialStore({
      redactor: createRedactor({ isolated: true }),
      dir,
      testScripts: {
        protect: traced(DPAPI_PROTECT_SCRIPT, 'gravar.txt'),
        unprotect: traced(DPAPI_UNPROTECT_SCRIPT, 'ler.txt'),
      },
    });
    for (const secret of CANARY_SECRETS) {
      await store.save(ACCOUNT, secret, meta());
      expect(await store.read(ACCOUNT)).toBe(secret);
      const gravar = read('gravar.txt');
      const ler = read('ler.txt');
      // o rastro funciona (vê os parâmetros dos cmdlets) e não vê o segredo — nem pedaço
      expect(gravar).toMatch(/BIND arg \[Security\.SecureString\] to parameter \[TypeName\]/);
      expect(ler).toMatch(/to parameter \[String\]/);
      for (const t of [gravar, ler]) {
        expect(findCanary(t)).toEqual([]);
        expect(findCanaryFragments(t)).toEqual([]);
      }
    }
    // controle positivo: o jeito antigo (texto puro em -String … -AsPlainText) APARECE no mesmo rastro
    const old = [
      "$ErrorActionPreference = 'Stop'",
      '$m = [Console]::In.ReadLine(); $k = [Console]::In.ReadLine()',
      '$n = $m.Length / 2; $mb = New-Object byte[] $n',
      'for ($i = 0; $i -lt $n; $i++) { $mb[$i] = [Convert]::ToByte($m.Substring(2 * $i, 2), 16) -bxor [Convert]::ToByte($k.Substring(2 * $i, 2), 16) }',
      '$x = ConvertTo-SecureString -String ([Text.Encoding]::UTF8.GetString($mb)) -AsPlainText -Force',
      '[Console]::Out.Write((ConvertFrom-SecureString -SecureString $x))',
    ].join('\n');
    const oldStore = createCredentialStore({
      redactor: createRedactor({ isolated: true }),
      dir: tempDir('vnbobo-cofre-'),
      testScripts: { protect: traced(old, 'antigo.txt') },
    });
    await oldStore.save(ACCOUNT, CANARY_TOKEN, meta());
    expect(findCanary(read('antigo.txt')).length).toBeGreaterThan(0);
    rmSync(traceDir, { recursive: true, force: true }); // o rastro do controle tem o canário: some já
  }, 90_000);

  it('script QUEBRADO que ecoa a entrada no stderr e falha: erro claro; o stderr é DESCARTADO (não volta em mensagem) e, como reforço, nem o cru tem o TEXTO do segredo (entrada mascarada)', async () => {
    const dir = tempDir('vnbobo-cofre-');
    const seen: ChildRecord[] = [];
    const broken = [
      "$ErrorActionPreference = 'Stop'",
      '$tudo = [Console]::In.ReadToEnd()',
      '[Console]::Error.WriteLine("quebrado: " + $tudo)',
      'throw "falha de propósito: $tudo"',
    ].join('\n');
    const store = createCredentialStore({
      redactor: createRedactor({ isolated: true }),
      dir,
      testScripts: { protect: broken },
      observeChild: (c) => void seen.push(c),
    });
    const e = await store.save(ACCOUNT, CANARY_TOKEN, meta()).catch((x: unknown) => x);
    expect((e as DeployError).code).toBe('vault.writeFailed');
    expect(seen).toHaveLength(1);
    expect(seen[0]?.code).not.toBe(0);
    expect(seen[0]?.stderr).toMatch(/quebrado|falha de propósito/);
    expect(scanChildForCanary(seen[0] as ChildRecord)).toEqual([]);
    expect(findCanary((e as Error).message)).toEqual([]);
    // a garantia de verdade: nada do stderr (nem a entrada mascarada que ele ecoou) volta na mensagem
    expect(`${(e as DeployError).message} ${(e as DeployError).whatToDo}`).not.toMatch(
      /quebrado|propósito|[0-9a-f]{32}/,
    );
    expect(existsSync(dir) ? readdirSync(dir).filter((f) => f.endsWith('.dpapi')) : []).toEqual([]);
    // e o de leitura quebrado também
    const ok = createCredentialStore({ redactor: createRedactor({ isolated: true }), dir });
    await ok.save(ACCOUNT, CANARY_TOKEN, meta());
    const seen2: ChildRecord[] = [];
    const brokenRead = createCredentialStore({
      redactor: createRedactor({ isolated: true }),
      dir,
      testScripts: { unprotect: broken },
      observeChild: (c) => void seen2.push(c),
    });
    const e2 = await brokenRead.read(ACCOUNT).catch((x: unknown) => x);
    expect((e2 as DeployError).code).toBe('vault.unreadable');
    expect(scanChildForCanary(seen2[0] as ChildRecord)).toEqual([]);
  }, 60_000);
});
