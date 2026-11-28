// @vitest-environment node
/**
 * Servidor local do editor: guarda de caminhos, rotas e somente leitura. Usa uma CÓPIA da
 * fixture sintética numa pasta temporária (nada de `local/`) e o pipeline de imagens desligado
 * (`variants: false`, sem sharp no teste).
 */
import { cpSync, mkdtempSync, rmSync } from 'node:fs';
import { createServer, request, type Server } from 'node:http';
import type { AddressInfo } from 'node:net';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import {
  createProjectMiddleware,
  isLocalHostHeader,
  isLoopbackAddress,
  isServableJson,
  isTrustedWrite,
  resolveInside,
} from '../dev/project-server.ts';
import { FIXTURE_DIR } from './support.ts';

describe('guarda de caminhos', () => {
  it('recusa tudo que tenta sair da pasta do projeto', () => {
    const base = join(tmpdir(), 'proj');
    for (const bad of ['', '../x', 'a/../../b', 'a/./b', '/etc/passwd', 'C:/Windows', 'a\\b', 'a//b', 'x\0y', '..']) {
      expect(resolveInside(base, bad)).toBeNull();
    }
    expect(resolveInside(base, 'chapters/ep1/a.json')).toBe(join(base, 'chapters', 'ep1', 'a.json'));
  });

  it('só serve project.json, chapters/** e data/** em JSON', () => {
    expect(isServableJson('project.json')).toBe(true);
    expect(isServableJson('chapters/ep1/prologo.json')).toBe(true);
    expect(isServableJson('data/cartas.json')).toBe(true);
    expect(isServableJson('import/report.json')).toBe(false);
    expect(isServableJson('patches/x.json')).toBe(false);
    expect(isServableJson('chapters/ep1/x.txt')).toBe(false);
  });
});

describe('quem pode falar com o servidor', () => {
  it('só o próprio PC e só com nome local no Host (contra DNS rebinding)', () => {
    for (const ok of ['127.0.0.1', '::1', '::ffff:127.0.0.1', '127.0.0.53'])
      expect(isLoopbackAddress(ok), ok).toBe(true);
    for (const bad of [undefined, '', '192.168.0.10', '::ffff:10.0.0.2', 'fe80::1', '128.0.0.1'])
      expect(isLoopbackAddress(bad), String(bad)).toBe(false);
    for (const ok of ['localhost:5175', 'LOCALHOST', '127.0.0.1:5175', '[::1]:5175', 'vnbobo.localhost:5175'])
      expect(isLocalHostHeader(ok), ok).toBe(true);
    for (const bad of [undefined, 'evil.example', 'evil.example:5175', 'localhost.evil.example', '192.168.0.10:5175'])
      expect(isLocalHostHeader(bad), String(bad)).toBe(false);
  });

  it('gravação (E02) só com mesma origem e o cabeçalho do editor', () => {
    const req = (headers: Record<string, string>, remoteAddress = '127.0.0.1') =>
      ({ headers, socket: { remoteAddress } }) as unknown as Parameters<typeof isTrustedWrite>[0];
    const good = {
      host: 'localhost:5175',
      origin: 'http://localhost:5175',
      'sec-fetch-site': 'same-origin',
      'x-vnbobo-editor': '1',
    };
    expect(isTrustedWrite(req(good))).toBe(true);
    expect(isTrustedWrite(req({ ...good, 'x-vnbobo-editor': '0' }))).toBe(false);
    expect(isTrustedWrite(req({ ...good, origin: 'https://evil.example' }))).toBe(false);
    expect(isTrustedWrite(req({ ...good, 'sec-fetch-site': 'cross-site' }))).toBe(false);
    expect(isTrustedWrite(req(good, '192.168.0.10'))).toBe(false);
    expect(isTrustedWrite(req({ ...good, host: 'evil.example' }))).toBe(false);
  });
});

describe('rotas', () => {
  let server: Server;
  let base = '';
  let root = '';

  beforeAll(async () => {
    root = mkdtempSync(join(tmpdir(), 'vnbobo-editor-'));
    cpSync(FIXTURE_DIR, join(root, 'local', 'demo'), { recursive: true });
    const mw = createProjectMiddleware({
      roots: { local: join(root, 'local'), fixture: join(root, 'nenhuma') },
      variants: false,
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

  it('Host de outro nome recebe 403 (mesmo vindo do próprio PC)', async () => {
    const status = await new Promise<number>((done, fail) => {
      const r = request(`${base}/__vnbobo/api/projects`, { headers: { host: 'evil.example' } }, (res) => {
        res.resume();
        done(res.statusCode ?? 0);
      });
      r.on('error', fail);
      r.end();
    });
    expect(status).toBe(403);
  });

  it('lista os projetos com capítulos e contagem', async () => {
    const r = await fetch(`${base}/__vnbobo/api/projects`);
    expect(r.status).toBe(200);
    expect(await r.json()).toEqual([
      {
        root: 'local',
        id: 'demo',
        title: 'Projeto mínimo (fixture)',
        chapters: [{ id: 'demo', title: 'Demonstração', slides: 4 }],
        slides: 4,
      },
    ]);
  });

  it('serve project.json e as seções; recusa o resto', async () => {
    const p = await fetch(`${base}/__vnbobo/local/demo/project.json`);
    expect(p.status).toBe(200);
    expect(p.headers.get('cache-control')).toBe('no-store');
    expect(((await p.json()) as { id: string }).id).toBe('minimal');
    expect((await fetch(`${base}/__vnbobo/local/demo/chapters/demo/main.json`)).status).toBe(200);
    expect((await fetch(`${base}/__vnbobo/local/demo/chapters/demo/..%2F..%2Fproject.json`)).status).toBe(404);
    expect((await fetch(`${base}/__vnbobo/local/demo/import/report.json`)).status).toBe(404);
    expect((await fetch(`${base}/__vnbobo/local/Demo/project.json`)).status).toBe(404);
    expect((await fetch(`${base}/__vnbobo/local/nada/project.json`)).status).toBe(404);
    expect((await fetch(`${base}/__vnbobo/local/demo/project.json`, { method: 'POST' })).status).toBe(405);
    expect((await fetch(`${base}/outra/rota`)).status).toBe(404);
  });

  it('imagens e mídia pelo AssetId, com o MIME do projeto', async () => {
    const img = await fetch(`${base}/__vnbobo/local/demo/image/b0bddbff73a4d537`);
    expect(img.status).toBe(200);
    expect(img.headers.get('content-type')).toBe('image/png');
    expect((await img.arrayBuffer()).byteLength).toBe(118);
    expect((await fetch(`${base}/__vnbobo/local/demo/media/b0bddbff73a4d537`)).status).toBe(200);
    expect((await fetch(`${base}/__vnbobo/local/demo/image/zzz`)).status).toBe(400);
    expect((await fetch(`${base}/__vnbobo/local/demo/image/0000000000000000`)).status).toBe(404);
  });

  it('fonts.css só com as fontes livres do projeto, e os .woff2 delas', async () => {
    const css = await (await fetch(`${base}/__vnbobo/local/demo/fonts.css`)).text();
    expect(css).toContain('font-family: "Comic Relief"');
    expect(css).toContain('font-family: "Carlito"');
    expect(css).not.toMatch(/Comic Sans|Calibri/);
    const url = /url\("([^"]+)"\)/.exec(css)?.[1];
    expect(url).toMatch(/^\/__vnbobo\/fonts\/.+\.woff2$/);
    const font = await fetch(`${base}${url}`);
    expect(font.status).toBe(200);
    expect(font.headers.get('content-type')).toBe('font/woff2');
    expect((await fetch(`${base}/__vnbobo/fonts/qualquer.woff2`)).status).toBe(404);
  });
});

describe('variantes de imagem (pipeline ligado)', () => {
  let server: Server;
  let base = '';
  let root = '';
  const logs: string[] = [];

  beforeAll(async () => {
    root = mkdtempSync(join(tmpdir(), 'vnbobo-editor-var-'));
    cpSync(FIXTURE_DIR, join(root, 'local', 'demo'), { recursive: true });
    const mw = createProjectMiddleware({
      roots: { local: join(root, 'local'), fixture: join(root, 'nenhuma') },
      cacheDir: join(root, 'cache'),
      log: (m) => void logs.push(m),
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

  it('chave fora do plano (cor nova ainda não gravada): o ORIGINAL com no-store e a falha NÃO fica lembrada (pedido 1 do E08)', async () => {
    const url = `${base}/__vnbobo/local/demo/image/b0bddbff73a4d537-0123456789abcdef`;
    for (let i = 0; i < 2; i++) {
      const r = await fetch(url);
      expect(r.status).toBe(200);
      expect(r.headers.get('cache-control')).toBe('no-store');
      expect((await r.arrayBuffer()).byteLength).toBe(118);
    }
    // cada pedido tenta de novo (o plano muda quando a seção é gravada): 2 tentativas, 2 avisos
    expect(logs.filter((m) => m.includes('variante desconhecida'))).toHaveLength(2);
    // a variante conhecida continua com cache longo
    const ok = await fetch(`${base}/__vnbobo/local/demo/image/b0bddbff73a4d537`);
    expect(ok.status).toBe(200);
    expect(ok.headers.get('cache-control')).toBe('public, max-age=3600');
  }, 60_000);
});
