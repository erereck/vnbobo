// @vitest-environment node
/**
 * O apoio dos testes da importação (W15, pedido 8 da L01): o `read ECONNRESET` intermitente do `import-app` sob carga
 * vinha de uma conexão MANTIDA VIVA pelo agente global do Node, reusada pelo cliente no mesmo instante em que o
 * servidor a fechava por ociosidade (5 s, o padrão). O `nodeFetcher` abre uma conexão por pedido e o servidor do teste
 * tem folga larga — aqui, contado: N pedidos = N conexões, todas fechadas no fim; e uma conexão ociosa NÃO cai em 5 s.
 */
import { createServer, request, type Server } from 'node:http';
import type { AddressInfo, Socket } from 'node:net';
import { afterEach, describe, expect, it } from 'vitest';
import { nodeFetcher, startImportServer } from './import-support.ts';

let closeAll: (() => Promise<void>)[] = [];
afterEach(async () => {
  for (const c of closeAll) await c();
  closeAll = [];
});

describe('apoio da importação: conexões (pedido 8 da L01)', () => {
  it('o nodeFetcher abre UMA conexão por pedido (nada reusado — sem a corrida com o fechamento por ociosidade)', async () => {
    const sockets = new Set<Socket>();
    const server: Server = createServer((_req, res) => res.end('ok'));
    server.on('connection', (s) => sockets.add(s));
    await new Promise<void>((done) => server.listen(0, '127.0.0.1', done));
    closeAll.push(() => new Promise((done) => server.close(() => done())));
    const base = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
    const fetcher = nodeFetcher(base);
    for (let i = 0; i < 5; i++) expect(await (await fetcher('/x')).text()).toBe('ok');
    expect(sockets.size).toBe(5);
    await new Promise((d) => setTimeout(d, 50));
    expect([...sockets].every((s) => s.destroyed)).toBe(true);
  });

  it('o servidor de teste não derruba uma conexão ociosa aos 5 s (folga de 60 s)', async () => {
    const s = await startImportServer({ builtinProfiles: async () => ({}) });
    closeAll.push(() => s.close());
    const port = Number(new URL(s.base).port);
    // um cliente que MANTÉM a conexão (como o agente global do Node): 2 pedidos na mesma conexão com 7 s entre eles —
    // sem a folga, o Node fecha a ociosa aos 5 s (+1 s interno) e o 2º pedido vai noutra (A/B medido na W15)
    const { Agent } = await import('node:http');
    const agent = new Agent({ keepAlive: true, maxSockets: 1 });
    closeAll.push(async () => agent.destroy());
    const get = (): Promise<{ status: number; socket: unknown }> =>
      new Promise((resolve, reject) => {
        const req = request({ host: '127.0.0.1', port, path: '/__vnbobo/import/profile/generic', agent }, (res) => {
          res.resume();
          res.on('end', () => resolve({ status: res.statusCode ?? 0, socket: req.socket }));
        });
        req.on('error', reject);
        req.end();
      });
    const a = await get();
    await new Promise((d) => setTimeout(d, 7_000));
    const b = await get();
    expect(a.status).toBeLessThan(500);
    expect(b.status).toBe(a.status);
    expect(b.socket).toBe(a.socket); // a MESMA conexão: o servidor não a fechou aos 5 s (+1)
  }, 30_000);
});
