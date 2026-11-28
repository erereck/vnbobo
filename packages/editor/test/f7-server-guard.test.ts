// @vitest-environment node
/**
 * Contrato das GUARDAS do servidor local do editor (S0 da F7 — PLANO_F7 S0 (b)/(c), regra 12, F7_DESENHO §18), ligado
 * na W14 pelo arquiteto de plantão da F7:
 *
 * - o despachante recolhe TODO `dev/*-route.ts` pelo nome — a MESMA lista na entrada do pacote portátil
 *   (`launcher/package.ts` → `updatableEntrySource`) e no reempacotar das versões (`launcher/release.ts`);
 * - escrita (POST/PUT/DELETE/PATCH) em CADA rota recolhida (i) sem `X-VNbobo-Editor`, (ii) com `Origin` de outro site,
 *   (iii) com `Sec-Fetch-Site: cross-site`, (iv) de endereço fora do loopback → 403 e a rota NÃO é chamada (espião);
 *   com a guarda, chega; GET/HEAD chegam sem ela; `untrustedWrites` abre SÓ a ação declarada;
 * - um erro cuja mensagem leva o token canário sai no `log` como `[token]` (o `catch` genérico e o `log` das rotas);
 * - as rotas de verdade: escrita sem a guarda = 403 em todas; `GET /__vnbobo/update/status` = 200 (`mode: 'repo'`) e
 *   `GET /__vnbobo/import/profile/generic` = 200 (pedidos 1 da U1 e da I2); SVG do projeto com a CSP `sandbox`
 *   (pedido 6 da A1).
 *
 * Dados sintéticos (a fixture `minimal` + um SVG gerado aqui).
 */
import { cpSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { createServer, type IncomingMessage, type Server, type ServerResponse } from 'node:http';
import type { AddressInfo } from 'node:net';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';
import { registerSecret } from '@vnbobo/deploy';
import { CANARY_OPAQUE, CANARY_TOKEN } from '@vnbobo/deploy/testing';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import {
  createProjectMiddleware,
  loadRouteFiles,
  routeFileNames,
  SVG_CSP,
  type EditorRoute,
  type Middleware,
} from '../dev/project-server.ts';
import { entrySource } from '../launcher/package.ts';
import { serverRouteFiles } from '../launcher/release.ts';
import { FIXTURE_DIR } from './support.ts';

const EDITOR = join(import.meta.dirname, '..');
const DEV = join(EDITOR, 'dev');
const WRITES = ['POST', 'PUT', 'DELETE', 'PATCH'] as const;
const HOST = '127.0.0.1:5177';

interface FakeRes {
  statusCode: number;
  headers: Record<string, string>;
  body: string;
  headersSent: boolean;
}

/** Chama o middleware com um pedido FALSO (dá para fingir o endereço de fora do loopback) e espera a resposta. */
function call(
  mw: Middleware,
  req: { url: string; method: string; headers?: Record<string, string>; remoteAddress?: string },
): Promise<FakeRes> {
  return new Promise((done) => {
    const out: FakeRes = { statusCode: 0, headers: {}, body: '', headersSent: false };
    const res = {
      get statusCode() {
        return out.statusCode;
      },
      set statusCode(v: number) {
        out.statusCode = v;
      },
      get headersSent() {
        return out.headersSent;
      },
      setHeader(k: string, v: string) {
        out.headers[k.toLowerCase()] = String(v);
      },
      end(b?: string) {
        out.body = b ?? '';
        out.headersSent = true;
        done(out);
      },
      destroy() {
        done(out);
      },
    } as unknown as ServerResponse;
    const fake = {
      url: req.url,
      method: req.method,
      headers: { host: HOST, ...req.headers },
      socket: { remoteAddress: req.remoteAddress ?? '127.0.0.1' },
    } as unknown as IncomingMessage;
    mw(fake, res, () => done({ ...out, statusCode: -1 }));
  });
}

/** Espião com o mesmo prefixo de uma rota de verdade. */
function spy(prefix: string, extra: Partial<EditorRoute> = {}): EditorRoute & { calls: string[] } {
  const calls: string[] = [];
  return {
    prefix,
    calls,
    handle(req, _res, ctx) {
      calls.push(`${req.method} ${ctx.parts.join('/')}`);
      ctx.send(200, 'ok');
    },
    ...extra,
  };
}

/** Os 4 jeitos de um pedido de escrita NÃO ser confiável (critério (b) do S0). */
const UNTRUSTED: readonly { name: string; headers: Record<string, string>; remoteAddress?: string }[] = [
  { name: '(i) sem X-VNbobo-Editor', headers: {} },
  { name: '(ii) Origin de outro site', headers: { 'x-vnbobo-editor': '1', origin: 'https://outro.example' } },
  { name: '(iii) Sec-Fetch-Site: cross-site', headers: { 'x-vnbobo-editor': '1', 'sec-fetch-site': 'cross-site' } },
  { name: '(iv) fora do loopback', headers: { 'x-vnbobo-editor': '1' }, remoteAddress: '192.168.0.10' },
];
const TRUSTED = { 'x-vnbobo-editor': '1', origin: `http://${HOST}`, 'sec-fetch-site': 'same-origin' };

describe('despachante: recolhe todo dev/*-route.ts (a mesma lista no pacote portátil)', () => {
  it('a lista do servidor = os arquivos *-route.ts de dev/; as 6 rotas da F4–F7 estão nela', () => {
    const files = readdirSync(DEV)
      .filter((n) => n.endsWith('-route.ts'))
      .sort();
    expect(routeFileNames()).toEqual(files);
    for (const n of [
      'deploy-route.ts',
      'import-route.ts',
      'preview-route.ts',
      'publish-route.ts',
      'scripts-route.ts',
      'update-route.ts',
    ])
      expect(files).toContain(n);
  });

  it('cada arquivo exporta um ROUTE válido, com prefixo único (nada ignorado ao carregar)', async () => {
    const notes: string[] = [];
    const routes = await loadRouteFiles((m) => notes.push(m));
    expect(notes).toEqual([]);
    expect(routes.length).toBe(routeFileNames().length);
    expect(new Set(routes.map((r) => r.prefix)).size).toBe(routes.length);
    // nenhuma exceção à guarda na F7 (F7_DESENHO §18: só declarada e revisada)
    expect(routes.filter((r) => r.untrustedWrites?.length).map((r) => r.prefix)).toEqual([]);
  }, 120_000);

  it('o pacote portátil embute as MESMAS rotas (entrada com a atualização) e o reempacotar das versões também', () => {
    const entry = entrySource();
    expect(entry).toMatch(/runUpdatable/);
    for (const n of routeFileNames()) expect(entry).toContain(pathToFileURL(join(DEV, n)).href);
    expect(serverRouteFiles().map((f) => f.slice(DEV.length + 1))).toEqual(routeFileNames());
  });
});

describe('despachante: nega por padrão (403 antes da rota)', () => {
  let prefixes: string[] = [];
  beforeAll(async () => {
    prefixes = (await loadRouteFiles(() => undefined)).map((r) => r.prefix);
  }, 120_000);

  it('escrita sem a guarda em CADA rota recolhida → 403 e o espião não é chamado (4 casos × 4 métodos)', async () => {
    expect(prefixes.length).toBeGreaterThanOrEqual(6);
    const spies = prefixes.map((p) => spy(p));
    const mw = createProjectMiddleware({ noRouteFiles: true, routes: spies, variants: false, log: () => undefined });
    for (const s of spies)
      for (const method of WRITES)
        for (const bad of UNTRUSTED) {
          const r = await call(mw, {
            url: `/__vnbobo/${s.prefix}/qualquer`,
            method,
            headers: bad.headers,
            ...(bad.remoteAddress ? { remoteAddress: bad.remoteAddress } : {}),
          });
          expect(r.statusCode, `${s.prefix} ${method} ${bad.name}`).toBe(403);
        }
    for (const s of spies) expect(s.calls, s.prefix).toEqual([]);
  });

  it('com a guarda a escrita chega à rota; leitura chega sem ela (fora do loopback, nunca)', async () => {
    const s = spy('exemplo');
    const mw = createProjectMiddleware({ noRouteFiles: true, routes: [s], variants: false, log: () => undefined });
    for (const method of WRITES) {
      const r = await call(mw, { url: '/__vnbobo/exemplo/acao', method, headers: TRUSTED });
      expect(r.statusCode, method).toBe(200);
    }
    for (const method of ['GET', 'HEAD']) {
      expect((await call(mw, { url: '/__vnbobo/exemplo/estado', method })).statusCode).toBe(200);
      const fora = await call(mw, { url: '/__vnbobo/exemplo/estado', method, remoteAddress: '10.0.0.5' });
      expect(fora.statusCode).toBe(403);
    }
    expect(s.calls).toEqual(['POST acao', 'PUT acao', 'DELETE acao', 'PATCH acao', 'GET estado', 'HEAD estado']);
  });

  it('untrustedWrites abre SÓ a ação declarada (e nunca fora do loopback)', async () => {
    const s = spy('celular', { untrustedWrites: ['ping'] });
    const mw = createProjectMiddleware({ noRouteFiles: true, routes: [s], variants: false, log: () => undefined });
    expect((await call(mw, { url: '/__vnbobo/celular/ping', method: 'POST' })).statusCode).toBe(200);
    expect((await call(mw, { url: '/__vnbobo/celular/outra', method: 'POST' })).statusCode).toBe(403);
    const fora = await call(mw, { url: '/__vnbobo/celular/ping', method: 'POST', remoteAddress: '192.168.0.2' });
    expect(fora.statusCode).toBe(403);
    expect(s.calls).toEqual(['POST ping']);
  });
});

describe('redator no log e no catch genérico (critério (c) do S0)', () => {
  it('erro com o canário (formato conhecido e valor registrado) sai como [token]; a resposta não leva o erro', async () => {
    registerSecret(CANARY_OPAQUE);
    const logs: string[] = [];
    const boom: EditorRoute = {
      prefix: 'quebra',
      handle(_req, _res, ctx) {
        ctx.log(`a rota viu ${CANARY_OPAQUE}`);
        throw new Error(`falhou com ${CANARY_TOKEN} e ${CANARY_OPAQUE}`);
      },
    };
    const mw = createProjectMiddleware({
      noRouteFiles: true,
      routes: [boom],
      variants: false,
      log: (m) => logs.push(m),
    });
    const r = await call(mw, { url: '/__vnbobo/quebra/x', method: 'GET' });
    expect(r.statusCode).toBe(500);
    expect(r.body).toBe('erro interno');
    const all = logs.join('\n');
    expect(all).toContain('[token]');
    expect(all).not.toContain(CANARY_TOKEN);
    expect(all).not.toContain(CANARY_OPAQUE);
    expect(all).not.toContain(Buffer.from(CANARY_OPAQUE).toString('base64').slice(4, 30));
  });
});

describe('rotas de verdade montadas pelo despachante (servidor HTTP)', () => {
  let server: Server;
  let base = '';
  let root = '';
  const logs: string[] = [];
  const SVG_ID = '0123456789abcdef';

  beforeAll(async () => {
    root = mkdtempSync(join(tmpdir(), 'vnbobo-f7-guard-'));
    const demo = join(root, 'local', 'demo');
    cpSync(FIXTURE_DIR, demo, { recursive: true });
    cpSync(FIXTURE_DIR, join(root, 'fixture', 'minimal'), { recursive: true });
    // um SVG sintético no projeto (como os da A1 e os `svgBlip` do importador)
    const project = JSON.parse(readFileSync(join(demo, 'project.json'), 'utf8')) as {
      assets: Record<string, unknown>;
    };
    project.assets[SVG_ID] = { kind: 'image', file: 'assets/arte.svg', mime: 'image/svg+xml' };
    writeFileSync(join(demo, 'project.json'), JSON.stringify(project));
    writeFileSync(
      join(demo, 'assets', 'arte.svg'),
      '<svg xmlns="http://www.w3.org/2000/svg" width="4" height="4"><rect width="4" height="4" fill="#c00"/></svg>',
    );
    // SEM `noRouteFiles`: todo dev/*-route.ts de verdade
    const mw = createProjectMiddleware({
      roots: { local: join(root, 'local'), fixture: join(root, 'fixture') },
      cacheDir: join(root, 'cache'),
      variants: false,
      log: (m) => logs.push(m),
    });
    server = createServer((req, res) =>
      mw(req, res, () => {
        res.statusCode = 404;
        res.end('fora');
      }),
    );
    await new Promise<void>((done) => server.listen(0, '127.0.0.1', done));
    base = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
  }, 120_000);

  afterAll(async () => {
    await new Promise<void>((done) => server.close(() => done()));
    rmSync(root, { recursive: true, force: true });
  });

  it('escrita sem o cabeçalho do editor em cada prefixo de verdade = 403', async () => {
    const prefixes = (await loadRouteFiles(() => undefined)).map((r) => r.prefix);
    for (const p of prefixes)
      for (const method of WRITES) {
        const r = await fetch(`${base}/__vnbobo/${p}/qualquer`, { method });
        expect(r.status, `${p} ${method}`).toBe(403);
        await r.arrayBuffer();
      }
  });

  it('GET /__vnbobo/update/status = 200 com mode "repo" (no repositório não há pacote com versões)', async () => {
    const r = await fetch(`${base}/__vnbobo/update/status`);
    expect(r.status).toBe(200);
    expect(((await r.json()) as { mode?: string }).mode).toBe('repo');
  });

  it('GET /__vnbobo/import/profile/generic = 200 (o perfil embutido pela rota da I2)', async () => {
    const r = await fetch(`${base}/__vnbobo/import/profile/generic`);
    expect(r.status).toBe(200);
    expect(typeof (await r.json())).toBe('object');
  });

  it('SVG do projeto (imagem e mídia) vai com a CSP sandbox e nosniff', async () => {
    for (const path of [`image/${SVG_ID}`, `media/${SVG_ID}`]) {
      const r = await fetch(`${base}/__vnbobo/local/demo/${path}`);
      expect(r.status, path).toBe(200);
      expect(r.headers.get('content-type')).toMatch(/^image\/svg\+xml/);
      expect(r.headers.get('content-security-policy')).toBe(SVG_CSP);
      expect(r.headers.get('x-content-type-options')).toBe('nosniff');
      expect(await r.text()).toContain('<svg');
    }
    // imagem que não é SVG: sem a CSP (só vale para o documento SVG)
    const project = JSON.parse(readFileSync(join(root, 'local', 'demo', 'project.json'), 'utf8')) as {
      assets: Record<string, { kind: string; file: string }>;
    };
    const png = Object.entries(project.assets).find(([, a]) => a.kind === 'image' && a.file.endsWith('.png'));
    if (png) {
      const r = await fetch(`${base}/__vnbobo/local/demo/image/${png[0]}`);
      expect(r.status).toBe(200);
      expect(r.headers.get('content-security-policy')).toBeNull();
      await r.arrayBuffer();
    }
  });

  it('nenhuma rota de verdade ficou de fora ao carregar', () => {
    expect(logs.filter((m) => /não carregou|não exporta ROUTE|reservado ou repetido/.test(m))).toEqual([]);
  });
});
