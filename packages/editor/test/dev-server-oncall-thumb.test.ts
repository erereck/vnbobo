// @vitest-environment node
/**
 * F8 — fechamento da onda 2a (arquiteto de plantão), pedido da F8.02: a miniatura `?w=` de um asset SEM variante de
 * cor sai do original e NÃO chama o `variantOnDemand` (que monta o plano de variantes do projeto inteiro e, num projeto
 * grande, segurava as leituras das seções). A imagem inteira (sem `?w=`) continua pelo pipeline de variantes.
 * Fixture `minimal` do formato (sintética).
 */
import { cpSync, mkdtempSync, rmSync } from 'node:fs';
import { createServer, type Server } from 'node:http';
import type { AddressInfo } from 'node:net';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import { createProjectMiddleware } from '../dev/project-server.ts';
import { FIXTURE_DIR } from './support.ts';

const calls = vi.hoisted(() => ({ keys: [] as string[] }));
vi.mock('@vnbobo/assets', async (orig) => {
  const real = await orig<typeof import('@vnbobo/assets')>();
  return {
    ...real,
    variantOnDemand: (...args: Parameters<typeof real.variantOnDemand>) => {
      calls.keys.push(args[1]);
      return real.variantOnDemand(...args);
    },
  };
});

let server: Server;
let base = '';
let root = '';

beforeAll(async () => {
  root = mkdtempSync(join(tmpdir(), 'vnbobo-editor-thumb-'));
  cpSync(FIXTURE_DIR, join(root, 'local', 'demo'), { recursive: true });
  const mw = createProjectMiddleware({
    roots: { local: join(root, 'local') },
    cacheDir: join(root, 'cache'),
    variants: true,
    noRouteFiles: true,
    log: () => undefined,
  });
  server = createServer((req, res) =>
    mw(req, res, () => {
      res.statusCode = 404;
      res.end('fora');
    }),
  );
  await new Promise<void>((done) => server.listen(0, '127.0.0.1', done));
  base = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
});

afterAll(async () => {
  await new Promise<void>((done) => server.close(() => done()));
  rmSync(root, { recursive: true, force: true });
});

describe('miniatura ?w= sem o plano de variantes (plantão 2a)', () => {
  it('asset sem variante: a miniatura não passa pelo variantOnDemand; a imagem inteira passa', async () => {
    const thumb = await fetch(`${base}/__vnbobo/local/demo/image/b0bddbff73a4d537?w=96`);
    expect(thumb.status).toBe(200);
    expect(thumb.headers.get('content-type')).toMatch(/^image\//);
    expect(calls.keys).toEqual([]);
    const full = await fetch(`${base}/__vnbobo/local/demo/image/b0bddbff73a4d537`);
    expect(full.status).toBe(200);
    expect(calls.keys).toEqual(['b0bddbff73a4d537']);
  });
});
