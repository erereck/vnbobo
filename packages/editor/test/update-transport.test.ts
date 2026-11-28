// @vitest-environment node
/**
 * TRANSPORTE da atualização (o único módulo da U1 com rede): só GET, sem credencial, com teto de bytes e
 * tempo-limite; redirecionamento conferido a cada salto; em teste SÓ `127.0.0.1` e em uso real SÓ `https:` — um
 * endereço de fora é recusado SEM fazer o pedido.
 */
import { createServer, type Server } from 'node:http';
import type { AddressInfo } from 'node:net';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { UpdateError } from '../launcher/update/errors.ts';
import { createUpdateTransport } from '../launcher/update/transport.ts';

const servers: Server[] = [];
afterEach(async () => {
  for (const s of servers.splice(0)) {
    s.closeAllConnections();
    await new Promise((ok) => s.close(ok));
  }
});

async function serve(handler: Parameters<typeof createServer>[1]): Promise<string> {
  const s = createServer(handler);
  servers.push(s);
  await new Promise<void>((ok) => s.listen(0, '127.0.0.1', () => ok()));
  return `http://127.0.0.1:${(s.address() as AddressInfo).port}`;
}

const codeOf = async (p: Promise<unknown>): Promise<string> => {
  try {
    await p;
    return 'ok';
  } catch (e) {
    return e instanceof UpdateError ? e.code : `outro: ${(e as Error).message}`;
  }
};

describe('endereços', () => {
  it('em teste: só 127.0.0.1 — github.com é recusado sem pedido nenhum', async () => {
    const fetcher = vi.fn<typeof fetch>();
    const t = createUpdateTransport({ userAgent: 'VNbobo/0.8.0', fetcher });
    expect(t.policy.allowLoopback).toBe(true);
    expect(await codeOf(t.get('https://github.com/x/novelo-update.json', { maxBytes: 10 }))).toBe('blocked-url');
    expect(await codeOf(t.get('http://localhost:1234/x', { maxBytes: 10 }))).toBe('blocked-url');
    expect(fetcher).not.toHaveBeenCalled();
  });

  it('em uso real (sem VITEST/VNBOBO_TEST): só https — http e 127.0.0.1 recusados sem pedido', async () => {
    const fetcher = vi.fn<typeof fetch>();
    const t = createUpdateTransport({ userAgent: 'VNbobo/0.8.0', env: {}, fetcher });
    expect(t.policy.allowLoopback).toBe(false);
    expect(await codeOf(t.get('http://127.0.0.1:1234/x', { maxBytes: 10 }))).toBe('blocked-url');
    expect(await codeOf(t.get('http://exemplo.invalid/x', { maxBytes: 10 }))).toBe('blocked-url');
    expect(fetcher).not.toHaveBeenCalled();
  });

  it('em uso real: segue https → https noutro host (Releases), recusa descer para http', async () => {
    const calls: string[] = [];
    const fetcher = vi.fn<typeof fetch>(async (input) => {
      const url = String(input);
      calls.push(url);
      if (url === 'https://github.com/u/vnbobo/releases/latest/download/novelo-update.json')
        return new Response(null, { status: 302, headers: { location: 'https://objects.example.invalid/m.json' } });
      if (url === 'https://objects.example.invalid/m.json') return new Response('{"ok":1}', { status: 200 });
      if (url === 'https://github.com/desce')
        return new Response(null, { status: 301, headers: { location: 'http://x.invalid/' } });
      return new Response(null, { status: 404 });
    });
    const t = createUpdateTransport({ userAgent: 'VNbobo/0.8.0', env: {}, fetcher });
    const bytes = await t.get('https://github.com/u/vnbobo/releases/latest/download/novelo-update.json', {
      maxBytes: 100,
    });
    expect(new TextDecoder().decode(bytes)).toBe('{"ok":1}');
    expect(await codeOf(t.get('https://github.com/desce', { maxBytes: 100 }))).toBe('blocked-url');
    expect(calls).not.toContain('http://x.invalid/');
    // sem credencial: nenhum cabeçalho além do User-Agent e do accept
    for (const c of fetcher.mock.calls) {
      const init = c[1] as RequestInit;
      expect(init.method).toBe('GET');
      expect(init.credentials).toBe('omit');
      expect(init.redirect).toBe('manual');
      expect(Object.keys(init.headers as Record<string, string>).sort()).toEqual(['accept', 'user-agent']);
    }
  });

  it('redirecionamento em teste para fora de 127.0.0.1 → recusado', async () => {
    const base = await serve((_, res) => res.writeHead(302, { location: 'http://localhost:9/fora' }).end());
    const t = createUpdateTransport({ userAgent: 'VNbobo/0.8.0' });
    expect(await codeOf(t.get(`${base}/x`, { maxBytes: 100 }))).toBe('blocked-url');
  });

  it('redirecionamentos demais → network', async () => {
    const base = await serve((req, res) => res.writeHead(302, { location: `${req.url}x` }).end());
    const t = createUpdateTransport({ userAgent: 'VNbobo/0.8.0' });
    expect(await codeOf(t.get(`${base}/a`, { maxBytes: 100 }))).toBe('network');
  });
});

describe('tamanho, tempo e erros', () => {
  it('Content-Length acima do teto → too-big; corpo que passa do teto sem Content-Length → too-big', async () => {
    const base = await serve((req, res) => {
      if (req.url === '/declarado') res.writeHead(200, { 'content-length': '5000' }).end('x'.repeat(5000));
      else {
        res.writeHead(200, { 'transfer-encoding': 'chunked' });
        for (let i = 0; i < 10; i++) res.write('y'.repeat(1000));
        res.end();
      }
    });
    const t = createUpdateTransport({ userAgent: 'VNbobo/0.8.0' });
    expect(await codeOf(t.get(`${base}/declarado`, { maxBytes: 4000 }))).toBe('too-big');
    expect(await codeOf(t.get(`${base}/fluxo`, { maxBytes: 4000 }))).toBe('too-big');
    expect((await t.get(`${base}/fluxo`, { maxBytes: 20_000 })).byteLength).toBe(10_000);
  });

  it('conexão que trava (cabeçalhos sem corpo) → network no tempo-limite de ociosidade', async () => {
    const base = await serve((_, res) => {
      res.writeHead(200, { 'content-length': '100' });
      res.flushHeaders();
    });
    const t = createUpdateTransport({ userAgent: 'VNbobo/0.8.0' });
    const t0 = performance.now();
    expect(await codeOf(t.get(`${base}/trava`, { maxBytes: 1000, idleMs: 300 }))).toBe('network');
    expect(performance.now() - t0).toBeLessThan(5000);
  });

  it('conexão que falha antes da resposta (keep-alive fechado pelo servidor): 1 nova tentativa; tempo/cancelamento não', async () => {
    const ok = (): Response => new Response('conteúdo', { status: 200 });
    const once = vi.fn<typeof fetch>();
    once.mockRejectedValueOnce(new TypeError('fetch failed')).mockResolvedValueOnce(ok());
    const t1 = createUpdateTransport({ userAgent: 'VNbobo/0.8.0', fetcher: once });
    expect(new TextDecoder().decode(await t1.get('http://127.0.0.1:9/x', { maxBytes: 100 }))).toBe('conteúdo');
    expect(once).toHaveBeenCalledTimes(2);
    const always = vi.fn<typeof fetch>(async () => {
      throw new TypeError('fetch failed');
    });
    const t2 = createUpdateTransport({ userAgent: 'VNbobo/0.8.0', fetcher: always });
    expect(await codeOf(t2.get('http://127.0.0.1:9/x', { maxBytes: 100 }))).toBe('network');
    expect(always).toHaveBeenCalledTimes(2);
    // cancelado pelo sinal (ou tempo esgotado): sem nova tentativa
    const ctrl = new AbortController();
    const aborting = vi.fn<typeof fetch>(async () => {
      ctrl.abort();
      throw new DOMException('cancelado', 'AbortError');
    });
    const t3 = createUpdateTransport({ userAgent: 'VNbobo/0.8.0', fetcher: aborting });
    expect(await codeOf(t3.get('http://127.0.0.1:9/x', { maxBytes: 100, signal: ctrl.signal }))).toBe('network');
    expect(aborting).toHaveBeenCalledTimes(1);
  });

  it('HTTP de erro e porta fechada → network (a frase não traz o endereço)', async () => {
    const base = await serve((_, res) => res.writeHead(500).end('erro do servidor com detalhes'));
    const t = createUpdateTransport({ userAgent: 'VNbobo/0.8.0' });
    let err: unknown = null;
    try {
      await t.get(`${base}/x`, { maxBytes: 100 });
    } catch (e) {
      err = e;
    }
    expect((err as UpdateError).code).toBe('network');
    expect((err as Error).message).not.toMatch(/127\.0\.0\.1|detalhes/);
    expect(await codeOf(t.get('http://127.0.0.1:1/x', { maxBytes: 100, timeoutMs: 2000 }))).toBe('network');
  });

  it('progresso por pedaço e cancelamento pelo sinal', async () => {
    const base = await serve((_, res) => {
      res.writeHead(200);
      res.write('a'.repeat(1000));
      setTimeout(() => res.end('b'.repeat(1000)), 50);
    });
    const t = createUpdateTransport({ userAgent: 'VNbobo/0.8.0' });
    const seen: number[] = [];
    await t.get(`${base}/p`, { maxBytes: 5000, onProgress: (n) => seen.push(n) });
    expect(seen.at(-1)).toBe(2000);
    const ctrl = new AbortController();
    ctrl.abort();
    expect(await codeOf(t.get(`${base}/p`, { maxBytes: 5000, signal: ctrl.signal }))).toBe('network');
  });
});
