/**
 * Frases de erro (critério D1 (f)): cada código HTTP mapeado tem a sua frase em pt-BR e "o que fazer", por hospedagem;
 * limite de requisições com "tente às hh:mm"; e as falsas que ECOAM a credencial na resposta não vazam nada.
 */
import { afterAll, describe, expect, it, vi } from 'vitest';
import { memoryStore } from '../src/credentials.ts';
import { driverFor } from '../src/driver.ts';
import {
  clockTime,
  DeployError,
  externalText,
  HOST_MESSAGE_MAX,
  httpError,
  NETWORK_MESSAGE_MAX,
  networkError,
  retryAtFrom,
} from '../src/errors.ts';
import { createRedactor } from '../src/redact.ts';
import { createTransport } from '../src/transport.ts';
import type { HostId } from '../src/types.ts';
import {
  CANARY_SECRETS,
  CANARY_TOKEN,
  fakeGitHub,
  fakeGitRemote,
  findCanary,
  findCanaryFragments,
  testDeployContext,
} from '../testing/index.ts';
import { sendJson, startFakeServer } from '../testing/http.ts';
import { cleanTemps, githubTarget, makeSite, tempDir } from './helpers.ts';
import { join } from 'node:path';

// máquina compartilhada (servidores locais, git e PowerShell de verdade): 5 s é pouco com tudo em paralelo
vi.setConfig({ testTimeout: 90_000 });

afterAll(cleanTemps);

const EXPECTED: Record<number, { code: string; message: RegExp; whatToDo: RegExp }> = {
  400: { code: 'request.invalid', message: /não aceitou o pedido/, whatToDo: /Confira o nome/ },
  401: {
    code: 'token.invalid',
    message: /recusou o token: ele venceu, foi apagado ou foi colado errado/,
    whatToDo: /token novo/,
  },
  402: { code: 'plan.required', message: /plano pago/, whatToDo: /outra hospedagem/ },
  403: { code: 'permission.denied', message: /não tem permissão/, whatToDo: /.+/ },
  404: { code: 'notFound', message: /não existe ou o token não o alcança/, whatToDo: /Confira o nome/ },
  409: { code: 'conflict', message: /o destino mudou/, whatToDo: /Publique de novo/ },
  413: { code: 'tooLarge', message: /grande demais/, whatToDo: /limites/ },
  422: { code: 'request.invalid', message: /não aceitou a configuração/, whatToDo: /Cloudflare/ },
  429: { code: 'rateLimit', message: /pediu para esperar/, whatToDo: /Tente de novo/ },
  500: { code: 'host.down', message: /com problemas agora \(erro 500\)/, whatToDo: /Espere alguns minutos/ },
  503: { code: 'host.down', message: /com problemas agora \(erro 503\)/, whatToDo: /só o que faltou/ },
  418: { code: 'host.unexpected', message: /inesperado \(código 418\)/, whatToDo: /Publique de novo/ },
};

describe('frase de cada código HTTP, por hospedagem', () => {
  for (const host of ['github', 'cloudflare', 'vercel'] as HostId[])
    for (const [status, exp] of Object.entries(EXPECTED))
      it(`${host} ${status} → ${exp.code}`, () => {
        const e = httpError(null, host, Number(status), { resource: 'fulano/jogo' });
        expect(e).toBeInstanceOf(DeployError);
        expect(e.code).toBe(exp.code);
        expect(e.message).toMatch(exp.message);
        expect(e.whatToDo).toMatch(exp.whatToDo);
        expect(e.httpStatus).toBe(Number(status));
        expect(e.message).toMatch(/^(O GitHub|A Cloudflare|A Vercel|O token|O repositório|O recurso)/);
      });

  it('403 com limite de requisições → "tente às hh:mm" (pelo retry-after ou x-ratelimit-reset)', () => {
    const now = new Date('2026-10-17T12:00:00Z');
    const at = retryAtFrom({ 'retry-after': '120' }, now);
    expect(at).toBe('2026-10-17T12:02:00.000Z');
    expect(retryAtFrom({ 'x-ratelimit-reset': String(Date.parse('2026-10-17T13:00:00Z') / 1000) }, now)).toBe(
      '2026-10-17T13:00:00.000Z',
    );
    expect(retryAtFrom({}, now)).toBeNull();
    const e = httpError(null, 'github', 403, { rateLimited: true, retryAt: at });
    expect(e.code).toBe('rateLimit');
    expect(e.whatToDo).toBe(`Nada foi perdido. Tente de novo às ${clockTime(at as string)}.`);
    expect(clockTime(at as string)).toMatch(/^\d{2}:\d{2}$/);
    expect(e.retryAt).toBe(at);
  });

  it('a mensagem da hospedagem vai redigida e curta', () => {
    const r = createRedactor({ isolated: true });
    r.add(CANARY_TOKEN);
    const e = httpError(r, 'github', 422, { hostMessage: `Validation failed for ${CANARY_TOKEN} ${'x'.repeat(400)}` });
    expect(findCanary(e.message)).toEqual([]);
    expect(e.message.length).toBeLessThan(400);
  });
});

describe('texto de fora: redigido INTEIRO antes do corte (nenhum PEDAÇO de credencial sobra)', () => {
  const r = createRedactor({ isolated: true });
  for (const s of CANARY_SECRETS) r.add(s);
  const leaks = (text: string): unknown[] => [...findCanary(text), ...findCanaryFragments(text)];

  it(`httpError: o segredo cruzando o corte (${HOST_MESSAGE_MAX} caracteres) em qualquer posição de 100 a 175`, () => {
    for (const secret of CANARY_SECRETS)
      for (let pad = 100; pad <= 175; pad++) {
        const hostMessage = `${'z'.repeat(pad)}${secret} depois`;
        for (const host of ['github', 'cloudflare', 'vercel'] as HostId[]) {
          const e = httpError(r, host, 401, { hostMessage });
          expect(leaks(`${e.message} ${e.whatToDo}`), `${host} pad ${pad}`).toEqual([]);
          if (pad + '[token]'.length <= HOST_MESSAGE_MAX) expect(e.message).toContain('[token]');
        }
      }
  });

  it('sem redator do fluxo (null): o do PROCESSO redige o que algum fluxo registrou, antes do corte', () => {
    for (const secret of CANARY_SECRETS) createRedactor().add(secret); // registra também no do processo
    for (const secret of CANARY_SECRETS)
      for (let pad = 130; pad <= 165; pad++) {
        const e = httpError(null, 'vercel', 401, { hostMessage: `${'z'.repeat(pad)}${secret}` });
        expect(leaks(e.message), `pad ${pad}`).toEqual([]);
        const n = networkError(null, '127.0.0.1', new Error(`${'y'.repeat(pad - 30)}${secret}`));
        expect(leaks(n.message), `rede pad ${pad - 30}`).toEqual([]);
      }
  });

  it(`networkError: o segredo cruzando o corte (${NETWORK_MESSAGE_MAX} caracteres) em qualquer posição de 90 a 135`, () => {
    for (const secret of CANARY_SECRETS)
      for (let pad = 90; pad <= 135; pad++) {
        const e = networkError(r, 'api.vercel.com', new Error(`${'y'.repeat(pad)}${secret}`));
        expect(leaks(e.message), `pad ${pad}`).toEqual([]);
      }
  });

  it('externalText: redige, junta espaços e só então corta (com "…")', () => {
    const t = externalText(r, `a\n\n b ${CANARY_SECRETS[1]} ${'c'.repeat(300)}`, 40);
    expect(t.startsWith('a b [token] ')).toBe(true);
    expect(t.endsWith('…')).toBe(true);
    expect(Array.from(t).length).toBe(41);
    expect(externalText(r, 'curta', 40)).toBe('curta');
    // o corte não deixa "[tok" pela metade
    expect(externalText(r, `${'w'.repeat(36)} ${CANARY_SECRETS[0]}`, 40)).toBe(`${'w'.repeat(36)} …`);
  });

  it('caminho de verdade: a Vercel (falsa, 127.0.0.1) responde 401 ECOANDO o token depois de 140 caracteres', async () => {
    const opaque = CANARY_SECRETS[1] as string;
    const server = await startFakeServer((ex) =>
      sendJson(ex.res, 401, { error: { code: 'forbidden', message: `${'z'.repeat(140)}${opaque}` } }),
    );
    try {
      const redactor = createRedactor({ isolated: true });
      const ctx = {
        credentials: memoryStore(redactor),
        redactor,
        transport: () => createTransport('vercel', { redactor, loopbackBase: { 'api.vercel.com': server.url } }),
      };
      const e = (await driverFor('vercel')
        .connect?.({ token: opaque }, ctx)
        .catch((x: unknown) => x)) as DeployError;
      expect(e).toBeInstanceOf(DeployError);
      expect(e.code).toBe('token.invalid');
      expect(e.message).toContain('z'.repeat(20));
      expect(leaks(`${e.message} ${e.whatToDo}`)).toEqual([]);
    } finally {
      await server.close();
    }
  });
});

describe('frases vindas das hospedagens falsas', () => {
  it('limite SECUNDÁRIO do GitHub no plano → rateLimit com a hora; resposta que ecoa a credencial não vaza', async () => {
    const git = await fakeGitRemote({ backend: 'js' });
    const api = await fakeGitHub({ git, secondaryRateLimit: ['GET /repos/{o}/{r}/pages'], echoCredentials: true });
    try {
      const ctx = testDeployContext({ github: api, git });
      const gh = driverFor('github-pages');
      await gh.connect?.({ token: CANARY_TOKEN, owner: git.owner, repo: git.repo }, ctx);
      const site = makeSite(join(tempDir(), 'site')).dir;
      const input = {
        target: githubTarget(git.owner, git.repo, 'https://x.github.io/y/'),
        projectId: 't',
        siteDir: site,
        hideFromSearch: true,
      };
      const e = (await gh.plan(input, ctx).catch((x: unknown) => x)) as DeployError;
      expect(e.code).toBe('rateLimit');
      expect(e.retryAt).toBeDefined();
      expect(e.whatToDo).toMatch(/Tente de novo às \d{2}:\d{2}\./);
      expect(e.message).toContain('secondary rate limit');
      expect(findCanary(`${e.message} ${e.whatToDo}`)).toEqual([]);
    } finally {
      await Promise.all([git.close(), api.close()]);
    }
  });

  it('token recusado pela hospedagem (401) ao conectar → token.invalid, sem eco do token', async () => {
    const git = await fakeGitRemote({ backend: 'js' });
    const api = await fakeGitHub({
      git,
      token: 'github_pat_OUTRO_valor_sintetico_que_nao_e_o_canario_000',
      echoCredentials: true,
    });
    try {
      const ctx = testDeployContext({ github: api, git });
      const e = (await driverFor('github-pages')
        .connect?.({ token: CANARY_TOKEN, owner: git.owner, repo: git.repo }, ctx)
        .catch((x: unknown) => x)) as DeployError;
      expect(e.code).toBe('token.invalid');
      expect(e.message).toContain('Bad credentials');
      expect(findCanary(`${e.message} ${e.whatToDo}`)).toEqual([]);
    } finally {
      await Promise.all([git.close(), api.close()]);
    }
  });
});
