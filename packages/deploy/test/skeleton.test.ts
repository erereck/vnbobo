/**
 * Esqueleto do S0 (arquiteto da F7, 17/10/2026): o que já valia (constantes do desenho, chave do cofre, erro, hosts do
 * transporte). D1 (17/10/2026): os stubs foram trocados pela implementação — aqui só a conferência de que nenhum sobrou;
 * os testes de cada parte estão em `redact`, `credentials`, `transport`, `plan`, `pack`, `github`, `cloudflare`,
 * `vercel`, `packages`, `errors`, `publish-file` e `canary-flow`.
 */
import { NotImplementedError } from '@vnbobo/format';
import { afterAll, describe, expect, it, vi } from 'vitest';
import * as deploy from '../src/index.ts';
import {
  ACCOUNT_RE,
  DEPLOY_CONFIG,
  DeployError,
  PUBLISH_FILE_NAME,
  REDACTED,
  RETAINED_FILE,
  TARGET_KINDS,
  TRANSPORT_HOSTS,
  createCredentialStore,
  createLiveClient,
  createRedactor,
  createTransport,
  driverFor,
  hostOfAccount,
  isAccountKey,
  memoryStore,
  publishedCopyRelPath,
  redact,
  registerSecret,
  serializePublishFile,
  validatePublishFile,
  type PublishFile,
  type Redactor,
} from '../src/index.ts';
import { fakeCloudflare, fakeGitHub, fakeGitRemote, fakeLiveSite, fakeVercel } from '../testing/index.ts';
import { cleanTemps, tempDir } from './helpers.ts';

// máquina compartilhada (servidores locais, git e PowerShell de verdade): 5 s é pouco com tudo em paralelo
vi.setConfig({ testTimeout: 90_000 });

afterAll(cleanTemps);

const fakeRedactor: Redactor = { add: () => undefined, redact: (t) => t };
const emptyFile: PublishFile = { version: 1, hideFromSearch: true, targets: [] };

describe('S0 — o que já vale', () => {
  it('nomes de arquivo e disposição do cache (contrato B1 × D1)', () => {
    expect(PUBLISH_FILE_NAME).toBe('publish.json');
    expect(RETAINED_FILE).toBe('game/retained.json');
    expect(publishedCopyRelPath('subteste', 'gh')).toBe('published/subteste/gh.build.json');
    expect(REDACTED).toBe('[token]');
  });

  it('números do desenho (F7_DESENHO §3–§5)', () => {
    expect(DEPLOY_CONFIG.planTtlMs).toBe(300_000);
    expect(DEPLOY_CONFIG.credentialMinLength).toBe(20);
    expect(DEPLOY_CONFIG.dpapiHeaderHex).toBe('01000000d08c9ddf0115d1118c7a00c04fc297eb');
    expect(DEPLOY_CONFIG.pagesPollIntervalMs * DEPLOY_CONFIG.pagesPollMax).toBe(DEPLOY_CONFIG.pagesWaitMaxMs);
  });

  it('chave do cofre pela regex FIXA (§2): aceita os três formatos, recusa o resto', () => {
    const ok = ['github:fulano/subteste', 'github:a-b/x.y_z-1', `cloudflare:${'0a'.repeat(16)}`, 'vercel:fulano_1'];
    const bad = [
      'github:fulano',
      'github:-/../../x',
      'github:a/b c',
      `github:${'a'.repeat(40)}/r`,
      'cloudflare:ABC',
      `cloudflare:${'0'.repeat(31)}`,
      'vercel:a/b',
      'gitlab:a/b',
      ' github:a/b',
      'github:a/b\n',
    ];
    for (const a of ok) expect(isAccountKey(a), a).toBe(true);
    for (const a of bad) expect(isAccountKey(a), JSON.stringify(a)).toBe(false);
    expect(ACCOUNT_RE.flags).toBe('');
    expect(hostOfAccount('github:fulano/subteste')).toBe('github');
    expect(hostOfAccount(`cloudflare:${'0'.repeat(32)}`)).toBe('cloudflare');
    expect(hostOfAccount('vercel:fulano')).toBe('vercel');
  });

  it('hosts FIXOS do transporte, no código (§5)', () => {
    expect(TRANSPORT_HOSTS).toEqual({
      github: ['api.github.com', 'github.com'],
      cloudflare: ['api.cloudflare.com'],
      vercel: ['api.vercel.com'],
    });
    expect(TARGET_KINDS).toEqual(['github-pages', 'cloudflare-workers', 'vercel', 'itch-zip', 'zip']);
  });

  it('DeployError leva código, frase e "o que fazer"', () => {
    const e = new DeployError('token.expired', 'O token venceu.', 'Crie um token novo.', { httpStatus: 401 });
    expect(e).toBeInstanceOf(Error);
    expect([e.name, e.code, e.message, e.whatToDo, e.httpStatus, e.retryAt]).toEqual([
      'DeployError',
      'token.expired',
      'O token venceu.',
      'Crie um token novo.',
      401,
      undefined,
    ]);
  });

  it('o barril expõe a API do esqueleto', () => {
    for (const name of [
      'validatePublishFile',
      'serializePublishFile',
      'createCredentialStore',
      'memoryStore',
      'createRedactor',
      'registerSecret',
      'redact',
      'createTransport',
      'createLiveClient',
      'driverFor',
      'isTestEnvironment',
      'isAccountKey',
    ])
      expect(typeof (deploy as Record<string, unknown>)[name], name).toBe('function');
  });
});

describe('D1 — nenhum stub sobrou (os testes de verdade estão nos arquivos de cada parte)', () => {
  const calls: [string, () => unknown][] = [
    ['validatePublishFile', () => validatePublishFile({ version: 1, targets: [] })],
    ['serializePublishFile', () => serializePublishFile(emptyFile)],
    ['createCredentialStore', () => createCredentialStore({ redactor: fakeRedactor, dir: tempDir() })],
    ['memoryStore', () => memoryStore()],
    ['createRedactor', () => createRedactor()],
    ['registerSecret', () => registerSecret('segredo-sintetico-de-teste')],
    ['redact', () => redact('texto')],
    [
      'createTransport',
      () => createTransport('github', { redactor: fakeRedactor, loopbackBase: 'http://127.0.0.1:1' }),
    ],
    ['createLiveClient', () => createLiveClient()],
    ['driverFor', () => TARGET_KINDS.map((k) => driverFor(k))],
  ];
  for (const [name, call] of calls)
    it(`${name} não é mais stub`, () => {
      expect(call).not.toThrow(NotImplementedError);
    });

  it('as hospedagens falsas sobem e descem (127.0.0.1)', async () => {
    const hosts = [await fakeGitRemote({ backend: 'js' }), await fakeCloudflare(), await fakeVercel()];
    const gh = await fakeGitHub();
    const live = await fakeLiveSite({ from: { dir: tempDir() } });
    for (const h of [...hosts, gh, live]) expect(h.url).toMatch(/^http:\/\/127\.0\.0\.1:\d+$/);
    await Promise.all([...hosts, gh, live].map((h) => h.close()));
  });

  it('um motorista por tipo de alvo; connect só nas hospedagens com conta', () => {
    for (const k of TARGET_KINDS) expect(driverFor(k).kind).toBe(k);
    expect(TARGET_KINDS.filter((k) => driverFor(k).connect)).toEqual(['github-pages', 'cloudflare-workers', 'vercel']);
  });
});
