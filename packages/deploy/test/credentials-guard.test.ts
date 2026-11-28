/**
 * Guarda do cofre e do transporte em TESTE (PLANO_F7 regra 2a, F7_DESENHO §19): com `VITEST` ou `VNBOBO_TEST`
 * definidos, o cofre REAL e o transporte real são recusados. `isTestEnvironment`: S0. O resto: D1 (marco 1) — inclusive
 * em processos FILHOS sem as variáveis (a guarda vale pelo ambiente do processo; nada aqui abre conexão).
 */
import { spawnSync } from 'node:child_process';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';
import { afterAll, describe, expect, it, vi } from 'vitest';
import {
  brandEnv,
  brandEnvName,
  createCredentialStore,
  createLiveClient,
  createRedactor,
  createTransport,
  DeployError,
  TEST_ENV_VARS,
  isTestEnvironment,
} from '../src/index.ts';
import { cleanTemps, tempDir } from './helpers.ts';

// máquina compartilhada (servidores locais, git e PowerShell de verdade): 5 s é pouco com tudo em paralelo
vi.setConfig({ testTimeout: 90_000 });

afterAll(cleanTemps);

const SRC = join(import.meta.dirname, '..', 'src');
const code = (fn: () => unknown): string | null => {
  try {
    fn();
    return null;
  } catch (e) {
    return e instanceof DeployError ? e.code : String(e);
  }
};

describe('isTestEnvironment', () => {
  it('este processo (Vitest) é de teste', () => {
    expect(process.env.VITEST).toBeDefined();
    expect(isTestEnvironment()).toBe(true);
  });

  it('VITEST ou VNBOBO_TEST (ou o antigo NOVELO_TEST, W19) definidos — com QUALQUER valor, até vazio ou "0" (na dúvida, é teste)', () => {
    expect(TEST_ENV_VARS).toEqual(['VITEST', 'VNBOBO_TEST', 'NOVELO_TEST']);
    for (const env of [
      { VITEST: 'true' },
      { VNBOBO_TEST: '1' },
      { VNBOBO_TEST: '0' },
      { VNBOBO_TEST: '' },
      { NOVELO_TEST: '1' },
      { NOVELO_TEST: '' },
    ])
      expect(isTestEnvironment(env), JSON.stringify(env)).toBe(true);
  });

  it('sem as variáveis não é teste', () => {
    expect(isTestEnvironment({})).toBe(false);
    expect(isTestEnvironment({ PATH: 'C:\\Windows', VNBOBO_GITHUB_TOKEN: undefined })).toBe(false);
  });
});

describe('brandEnv (W19: variáveis VNBOBO_*, com a antiga NOVELO_* de reserva)', () => {
  it('a nova vale; sem ela, a antiga; nenhuma = undefined', () => {
    expect(brandEnv('SITE_URL', { VNBOBO_SITE_URL: 'a', NOVELO_SITE_URL: 'b' })).toBe('a');
    expect(brandEnv('SITE_URL', { NOVELO_SITE_URL: 'b' })).toBe('b');
    expect(brandEnv('SITE_URL', { VNBOBO_SITE_URL: '', NOVELO_SITE_URL: 'b' })).toBe('');
    expect(brandEnv('SITE_URL', {})).toBeUndefined();
  });

  it('brandEnvName: o nome da variável que foi lida (as mensagens citam a que a pessoa definiu)', () => {
    expect(brandEnvName('BUILD_ALLOW', { NOVELO_BUILD_ALLOW: 'x' })).toBe('NOVELO_BUILD_ALLOW');
    expect(brandEnvName('BUILD_ALLOW', { VNBOBO_BUILD_ALLOW: 'x', NOVELO_BUILD_ALLOW: 'y' })).toBe(
      'VNBOBO_BUILD_ALLOW',
    );
    expect(brandEnvName('BUILD_ALLOW', { VNBOBO_BUILD_ALLOW: '', NOVELO_BUILD_ALLOW: 'y' })).toBe('VNBOBO_BUILD_ALLOW');
    expect(brandEnvName('BUILD_ALLOW', {})).toBe('VNBOBO_BUILD_ALLOW');
  });
});

describe('cofre e transporte reais recusados em teste (D1 marco 1)', () => {
  const redactor = createRedactor({ isolated: true });

  it('createCredentialStore sem `dir` em teste → recusa (frase clara), sem tocar em %LOCALAPPDATA%\\VNbobo', () => {
    expect(code(() => createCredentialStore({ redactor }))).toBe('vault.testRefused');
    // mesmo com um `env` que finge não ser teste: a guarda olha o ambiente do PROCESSO também
    expect(code(() => createCredentialStore({ redactor, env: { LOCALAPPDATA: 'C:\\x' } }))).toBe('vault.testRefused');
  });

  it('createCredentialStore com `dir` = a pasta real (ou fora da pasta temporária) em teste → recusa', () => {
    const real = process.env.LOCALAPPDATA ? join(process.env.LOCALAPPDATA, 'VNbobo', 'credentials') : 'C:\\VNbobo';
    expect(code(() => createCredentialStore({ redactor, dir: real }))).toBe('vault.testRefused');
    expect(code(() => createCredentialStore({ redactor, dir: join(import.meta.dirname, 'cofre') }))).toBe(
      'vault.testRefused',
    );
  });

  it('createCredentialStore com `dir` temporária em teste → aceita (o canário do cofre usa esta)', () => {
    expect(code(() => createCredentialStore({ redactor, dir: tempDir() }))).toBeNull();
  });

  it('createTransport sem `loopbackBase` em teste → recusa; `loopbackBase` fora de 127.0.0.1 → recusa sempre', () => {
    expect(code(() => createTransport('github', { redactor }))).toBe('transport.testRefused');
    expect(code(() => createTransport('github', { redactor, env: {} }))).toBe('transport.testRefused');
    for (const base of [
      'http://localhost:9',
      'https://127.0.0.1:9',
      'http://10.0.0.2:9',
      'http://127.0.0.1:9/caminho',
      'http://127.0.0.1',
    ])
      expect(
        code(() => createTransport('github', { redactor, loopbackBase: base })),
        base,
      ).toBe('transport.loopback');
    expect(
      code(() => createTransport('vercel', { redactor, loopbackBase: { 'api.github.com': 'http://127.0.0.1:9' } })),
    ).toBe('transport.host');
    expect(code(() => createTransport('github', { redactor, loopbackBase: 'http://127.0.0.1:9' }))).toBeNull();
  });

  it('a conferência "no ar" em teste só fala com 127.0.0.1', async () => {
    const live = createLiveClient();
    const e = await live.get('https://fulano.github.io/jogo/game/build.json').catch((x: unknown) => x);
    expect((e as DeployError).code).toBe('live.url');
  });
});

describe('fora de teste (processo filho SEM VITEST/VNBOBO_TEST; nada abre conexão)', () => {
  const run = (extra: Record<string, string> = {}): Record<string, string | null> => {
    const env: Record<string, string> = {};
    for (const [k, v] of Object.entries(process.env))
      if (
        v !== undefined &&
        !k.startsWith('VITEST') &&
        k !== 'VNBOBO_TEST' &&
        k !== 'NOVELO_TEST' &&
        k !== 'NODE_OPTIONS'
      )
        env[k] = v;
    Object.assign(env, extra);
    const u = (f: string): string => pathToFileURL(join(SRC, f)).href;
    const script = `
      import { createTransport } from '${u('transport.ts')}';
      import { createCredentialStore } from '${u('credentials.ts')}';
      import { createRedactor } from '${u('redact.ts')}';
      const redactor = createRedactor();
      const c = (fn) => { try { fn(); return null; } catch (e) { return e.code ?? String(e); } };
      console.log(JSON.stringify({
        loopback: c(() => createTransport('github', { redactor, loopbackBase: 'http://127.0.0.1:9' })),
        real: c(() => createTransport('github', { redactor })),
        testScripts: c(() => createCredentialStore({ redactor, dir: ${JSON.stringify(tempDir())}, testScripts: { protect: 'x' } })),
        observe: c(() => createCredentialStore({ redactor, dir: ${JSON.stringify(tempDir())}, observeChild: () => {} })),
        // o cofre REAL (pasta padrão) só é criado (nunca usado) — e só quando VNBOBO_TEST está definido (deve recusar)
        vault: (process.env.VNBOBO_TEST ?? process.env.NOVELO_TEST) !== undefined ? c(() => createCredentialStore({ redactor })) : 'não testado',
      }));`;
    const r = spawnSync(process.execPath, ['--input-type=module', '-e', script], {
      env,
      encoding: 'utf8',
      windowsHide: true,
    });
    expect(r.status, r.stderr).toBe(0);
    return JSON.parse(r.stdout.trim().split('\n').at(-1) as string) as Record<string, string | null>;
  };

  it('sem as variáveis: hospedagem falsa e opções de teste do cofre são RECUSADAS; o transporte real é criado', () => {
    expect(run()).toEqual({
      loopback: 'transport.loopbackOutsideTest',
      real: null,
      testScripts: 'vault.testOnly',
      observe: 'vault.testOnly',
      vault: 'não testado',
    });
  });

  it('só VNBOBO_TEST=1 (roteiro do editor em modo de teste): o transporte real e o cofre real são RECUSADOS', () => {
    expect(run({ VNBOBO_TEST: '1' })).toMatchObject({
      loopback: null,
      real: 'transport.testRefused',
      vault: 'vault.testRefused',
    });
  });

  // W19 (rename): um roteiro (ou janela preta) de antes ainda define o nome ANTIGO — continua sendo teste
  it('só o antigo NOVELO_TEST=1: o transporte real e o cofre real também são RECUSADOS', () => {
    expect(run({ NOVELO_TEST: '1' })).toMatchObject({
      loopback: null,
      real: 'transport.testRefused',
      vault: 'vault.testRefused',
    });
  });
});
