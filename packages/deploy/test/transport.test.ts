/**
 * Transporte (F7_DESENHO §5; critério D1 (f)): hosts FIXOS (fora da lista = recusa, sem pedido), redirecionamento só
 * no mesmo host e esquema, credencial só no cabeçalho e registrada no redator na hora, envio em fluxo com progresso,
 * queda de rede com frase redigida, e a conferência "no ar" SEM credencial. Servidor local de `testing/http.ts`.
 */
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import { DeployError } from '../src/errors.ts';
import { createRedactor } from '../src/redact.ts';
import { createLiveClient, createTransport, TRANSPORT_HOSTS } from '../src/transport.ts';
import { sendJson, startFakeServer, type StartedServer } from '../testing/http.ts';
import { CANARY_TOKEN, findCanary } from '../testing/index.ts';

// máquina compartilhada (servidores locais, git e PowerShell de verdade): 5 s é pouco com tudo em paralelo
vi.setConfig({ testTimeout: 90_000 });

let server: StartedServer;
const seen: { path: string; auth: string | undefined; body: number }[] = [];

beforeAll(async () => {
  server = await startFakeServer((ex) => {
    seen.push({ path: ex.path, auth: ex.req.headers.authorization, body: ex.body.length });
    if (ex.path === '/vai-para-fora') {
      ex.res.writeHead(302, { location: 'https://outro-host.exemplo.com/roubar' });
      return void ex.res.end();
    }
    if (ex.path === '/vai-para-dentro') {
      ex.res.writeHead(307, { location: '/destino' });
      return void ex.res.end();
    }
    if (ex.path === '/vai-para-http') {
      ex.res.writeHead(301, { location: 'http://api.github.com/x' });
      return void ex.res.end();
    }
    if (ex.path === '/ao-vivo-redir') {
      ex.res.writeHead(301, { location: '/ao-vivo' });
      return void ex.res.end();
    }
    sendJson(ex.res, 200, { ok: true, path: ex.path, bytes: ex.body.length });
  });
});
afterAll(() => server.close());

const t = (redactor = createRedactor({ isolated: true })) =>
  createTransport('github', { redactor, loopbackBase: { 'api.github.com': server.url, 'github.com': server.url } });

describe('transporte com hosts fixos', () => {
  it('lista fixa no código: GitHub, Cloudflare, Vercel', () => {
    expect(TRANSPORT_HOSTS).toEqual({
      github: ['api.github.com', 'github.com'],
      cloudflare: ['api.cloudflare.com'],
      vercel: ['api.vercel.com'],
    });
  });

  it('host fora da lista, http, porta, usuário na URL → recusa SEM fazer o pedido', async () => {
    const before = seen.length;
    for (const url of [
      'https://api.cloudflare.com/client/v4/user',
      'https://evil.exemplo.com/x',
      'http://api.github.com/user',
      'https://api.github.com:8443/user',
      'https://x-access-token:abc@github.com/o/r.git',
    ]) {
      const e = await t()
        .request({ method: 'GET', url })
        .catch((x: unknown) => x);
      expect(e, url).toBeInstanceOf(DeployError);
      expect(['transport.host', 'transport.url']).toContain((e as DeployError).code);
    }
    expect(seen.length).toBe(before);
  });

  it('redirecionamento para OUTRO host → recusa; para http → recusa; mesmo host → segue', async () => {
    const e1 = await t()
      .request({ method: 'GET', url: 'https://api.github.com/vai-para-fora' })
      .catch((x: unknown) => x);
    expect((e1 as DeployError).code).toBe('transport.redirect');
    expect((e1 as DeployError).message).toContain('outro-host.exemplo.com');
    const e2 = await t()
      .request({ method: 'GET', url: 'https://api.github.com/vai-para-http' })
      .catch((x: unknown) => x);
    expect((e2 as DeployError).code).toBe('transport.redirect');
    const ok = await t().request({ method: 'GET', url: 'https://api.github.com/vai-para-dentro' });
    expect(ok.status).toBe(200);
    expect(JSON.parse(Buffer.from(ok.body).toString())).toMatchObject({ path: '/destino' });
  });

  it('o cabeçalho authorization (e o valor depois do esquema) entra no redator na hora; nunca vai na URL', async () => {
    const r = createRedactor({ isolated: true });
    const res = await t(r).request({
      method: 'GET',
      url: 'https://api.github.com/user',
      headers: { Authorization: `Bearer ${CANARY_TOKEN}` },
    });
    expect(res.status).toBe(200);
    expect(seen.at(-1)?.auth).toBe(`Bearer ${CANARY_TOKEN}`);
    expect(seen.at(-1)?.path).toBe('/user');
    expect(r.redact(`falhou com ${CANARY_TOKEN}`)).toBe('falhou com [token]');
  });

  it('corpo em FLUXO (AsyncIterable) com progresso', async () => {
    async function* gen(): AsyncGenerator<Uint8Array> {
      for (let i = 0; i < 5; i++) yield new Uint8Array(1000).fill(i);
    }
    const sent: number[] = [];
    const res = await t().request({
      method: 'POST',
      url: 'https://github.com/o/r.git/git-receive-pack',
      body: gen(),
      onSent: (n) => sent.push(n),
    });
    expect(JSON.parse(Buffer.from(res.body).toString())).toMatchObject({ bytes: 5000 });
    expect(sent.at(-1)).toBe(5000);
  });

  it('queda de rede → network.down com frase em pt-BR e sem segredo', async () => {
    const r = createRedactor({ isolated: true });
    const dead = await startFakeServer(() => undefined);
    const url = dead.url;
    await dead.close();
    const e = await createTransport('github', { redactor: r, loopbackBase: url })
      .request({
        method: 'GET',
        url: 'https://api.github.com/user',
        headers: { authorization: `Bearer ${CANARY_TOKEN}` },
      })
      .catch((x: unknown) => x);
    expect((e as DeployError).code).toBe('network.down');
    expect((e as DeployError).whatToDo).toMatch(/só o que faltou/);
    expect(findCanary(`${(e as Error).message} ${(e as DeployError).whatToDo}`)).toEqual([]);
  });
});

describe('conferência "no ar" (sem credencial)', () => {
  it('GET sem authorization, segue redirecionamento, no-cache', async () => {
    const res = await createLiveClient().get(`${server.url}/ao-vivo-redir?v=1`);
    expect(res.status).toBe(200);
    const last = seen.at(-1);
    expect(last?.path).toBe('/ao-vivo');
    expect(last?.auth).toBeUndefined();
  });
});
