// @vitest-environment node
/**
 * L11 — achado do roteiro do Heli (`e2e/L11-heli.ts`): dois pedidos "gravar os tipos" (`/__vnbobo/scripts/types/…`) ao
 * MESMO tempo para o mesmo projeto (abrir o Editor de Scripts e o Novo Script) usavam o MESMO arquivo temporário — o
 * 2º `rename` achava o temporário já movido e a rota respondia 500 (erro no console do editor). Agora cada gravação tem
 * o seu temporário e as duas respondem 200 com os arquivos certos no lugar, sem sobrar temporário. Projeto SINTÉTICO.
 */
import { cpSync, mkdtempSync, readdirSync, readFileSync, rmSync } from 'node:fs';
import { createServer, type Server } from 'node:http';
import type { AddressInfo } from 'node:net';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { createProjectMiddleware } from '../dev/project-server.ts';
import { createScriptsRoute } from '../dev/scripts-route.ts';
import { generatedTypeFiles } from '../src/code/dts.ts';
import { FIXTURE_DIR } from './support.ts';

let root = '';
let base = '';
let server: Server;
const route = createScriptsRoute({ tscPath: () => null, watchWaitMs: 500 });

beforeAll(async () => {
  root = mkdtempSync(join(tmpdir(), 'vnbobo-l11-types-'));
  cpSync(FIXTURE_DIR, join(root, 'local', 'demo'), { recursive: true });
  const mw = createProjectMiddleware({
    roots: { local: join(root, 'local') },
    cacheDir: join(root, 'cache'),
    variants: false,
    noRouteFiles: true,
    routes: [route],
    log: () => undefined,
  });
  server = createServer((req, res) =>
    mw(req, res, () => {
      res.statusCode = 404;
      res.end();
    }),
  );
  await new Promise<void>((done) => server.listen(0, '127.0.0.1', done));
  base = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
});

afterAll(async () => {
  route.close();
  server.closeAllConnections?.();
  await new Promise<void>((done) => server.close(() => done()));
  rmSync(root, { recursive: true, force: true });
});

describe('L11 — gravar os tipos dos scripts com pedidos simultâneos', () => {
  it('8 pedidos ao mesmo tempo: todos 200, os arquivos certos no lugar e nenhum temporário sobrando', async () => {
    const post = (): Promise<Response> =>
      fetch(`${base}/__vnbobo/scripts/types/local/demo`, {
        method: 'POST',
        headers: { 'x-vnbobo-editor': '1', 'content-type': 'application/json', origin: base },
        body: '{}',
      });
    const replies = await Promise.all(Array.from({ length: 8 }, post));
    expect(replies.map((r) => r.status)).toEqual(Array(8).fill(200));
    for (const [path, text] of Object.entries(generatedTypeFiles()))
      expect(readFileSync(join(root, 'local', 'demo', ...path.split('/')), 'utf8')).toBe(text);
    expect(readdirSync(join(root, 'local', 'demo', 'scripts')).filter((f) => f.endsWith('.tmp'))).toEqual([]);
  });
});
