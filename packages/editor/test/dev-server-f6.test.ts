// @vitest-environment node
/**
 * Servidor local e a F6 (PLANO_F6 L01 "Servidor local", critérios (e) e (i)): a rota `fs/` aceita
 * `scripts/**\/*.{ts,js,mjs}` (TEXTO UTF-8, LF, ≤ 1 MB) com a MESMA guarda de gravação e valida `project.json`/seções
 * com `ENGINE_ACCEPT` (o PUT de uma seção com `timers` é ACEITO); nada do que chega é executado. A rota de exemplo
 * `scripts-route.ts` (vazia) é montada no servidor do repositório e na entrada do pacote portátil. Dados sintéticos
 * (a fixture `minimal` com campos da F6 acrescentados).
 */
import { cpSync, existsSync, mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { createServer, type Server } from 'node:http';
import type { AddressInfo } from 'node:net';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { serializeDocument, type Project, type SectionFile } from '@vnbobo/format';
import { createProjectMiddleware, resolveInside } from '../dev/project-server.ts';
import { contentIssue, isPortableSegment, isWritablePath, MAX_SCRIPT_BYTES } from '../dev/project-write.ts';
import { MAX_SCRIPT_BYTES as EDITOR_MAX_SCRIPT_BYTES, isScriptPath } from '../src/doc/model.ts';
import { entrySource } from '../launcher/package.ts';
import { FIXTURE_DIR } from './support.ts';

let server: Server;
let base = '';
let root = '';
const W = { 'x-vnbobo-editor': '1' };
const at = (path: string, init?: RequestInit): Promise<Response> => fetch(`${base}${path}`, init);
const enc = new TextEncoder();

beforeAll(async () => {
  root = mkdtempSync(join(tmpdir(), 'vnbobo-editor-f6-'));
  cpSync(FIXTURE_DIR, join(root, 'local', 'demo'), { recursive: true });
  cpSync(FIXTURE_DIR, join(root, 'fixture', 'minimal'), { recursive: true });
  // SEM `noRouteFiles`: as rotas de `dev/*-route.ts` do repositório são montadas (a `scripts-route.ts` inclusive)
  const mw = createProjectMiddleware({
    roots: { local: join(root, 'local'), fixture: join(root, 'fixture') },
    cacheDir: join(root, 'cache'),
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

function fixtureSection(): SectionFile {
  return JSON.parse(readFileSync(join(FIXTURE_DIR, 'chapters', 'demo', 'main.json'), 'utf8')) as SectionFile;
}

describe('rota fs/ com a F6 (L01 e)', () => {
  it('o PUT de uma SEÇÃO com `timers`/`watches` é ACEITO (a guarda do servidor é `ENGINE_ACCEPT`)', async () => {
    const sec = fixtureSection();
    const s0 = sec.slides[0]!;
    sec.slides[0] = {
      ...s0,
      timers: [{ id: 't1', afterMs: 5000, actions: [{ do: 'next' }] }],
      watches: [{ id: 'w1', when: 'true', actions: [] }],
    } as typeof s0;
    const body = serializeDocument(sec);
    const r = await at('/__vnbobo/local/demo/fs/chapters/demo/main.json', { method: 'PUT', body, headers: W });
    expect(r.status).toBe(204);
    expect(readFileSync(join(root, 'local', 'demo', 'chapters', 'demo', 'main.json'), 'utf8')).toBe(body);
  });

  it('o PUT do project.json com Regras do Capítulo é ACEITO; inválido continua recusado (422)', async () => {
    const p = JSON.parse(readFileSync(join(FIXTURE_DIR, 'project.json'), 'utf8')) as Project;
    p.chapters[0]!.watches = [{ id: 'cw1', when: 'true', actions: [{ do: 'goto', slide: 'demo.s259' }] }];
    const ok = await at('/__vnbobo/local/demo/fs/project.json', {
      method: 'PUT',
      body: serializeDocument(p),
      headers: W,
    });
    expect(ok.status).toBe(204);
    const bad = { ...p, chapters: [{ ...p.chapters[0]!, watches: [{ id: 'x', actions: [] }] }] };
    const r = await at('/__vnbobo/local/demo/fs/project.json', {
      method: 'PUT',
      body: JSON.stringify(bad),
      headers: W,
    });
    expect(r.status).toBe(422);
  });

  it('scripts/**: texto LF ≤ 1 MB gravado e lido; CRLF, binário e > 1 MB recusados; fora de scripts/ não', async () => {
    expect(MAX_SCRIPT_BYTES).toBe(EDITOR_MAX_SCRIPT_BYTES);
    for (const ok of ['scripts/heli.ts', 'scripts/a/b/c.js', 'scripts/x.mjs', 'scripts/heli.ts.tmp'])
      expect(isWritablePath(ok), ok).toBe(true);
    for (const no of ['scripts/heli.css', 'scripts/../x.ts', 'heli.ts', 'scripts/', 'data/x.ts'])
      expect(isWritablePath(no), no).toBe(false);
    const text = 'export default { title: "Heli" };\n';
    const put = await at('/__vnbobo/local/demo/fs/scripts/heli.ts', { method: 'PUT', body: text, headers: W });
    expect(put.status).toBe(204);
    const got = await at('/__vnbobo/local/demo/fs/scripts/heli.ts');
    expect(got.status).toBe(200);
    expect(await got.text()).toBe(text);
    const listed = (await (await at('/__vnbobo/local/demo/fs/scripts?list=1')).json()) as string[];
    expect(listed).toEqual(['scripts/heli.ts']);
    // sem a guarda de gravação: 403 (nada é gravado)
    const untrusted = await at('/__vnbobo/local/demo/fs/scripts/outro.ts', { method: 'PUT', body: text });
    expect(untrusted.status).toBe(403);
    expect(existsSync(join(root, 'local', 'demo', 'scripts', 'outro.ts'))).toBe(false);
    // exemplo embutido: somente leitura
    const fx = await at('/__vnbobo/fixture/minimal/fs/scripts/x.ts', { method: 'PUT', body: text, headers: W });
    expect(fx.status).toBe(403);
    // conteúdo
    expect(await contentIssue('scripts/a.ts', enc.encode('a\r\nb'))).toMatch(/LF/);
    expect(await contentIssue('scripts/a.ts', new Uint8Array([0xff, 0xfe, 0x00]))).toMatch(/UTF-8/);
    expect(await contentIssue('scripts/a.ts', new Uint8Array(MAX_SCRIPT_BYTES + 1).fill(0x61))).toMatch(/1 MB/);
    expect(await contentIssue('scripts/a.ts', enc.encode('export {};\n'))).toBeNull();
    const crlf = await at('/__vnbobo/local/demo/fs/scripts/crlf.ts', { method: 'PUT', body: 'a\r\n', headers: W });
    expect(crlf.status).toBe(422);
  });

  it('segmento que o Windows não guarda igual (ponto/espaço no fim, nome reservado): recusado nos DOIS lados', async () => {
    // verificador da L01: `scripts/..../x.ts` gravava (204) uma pasta "...." que o Explorador não abre nem apaga
    const bad = [
      'scripts/..../x.ts',
      'scripts/a./x.ts',
      'scripts/a /x.ts',
      'scripts/con/x.ts',
      'scripts/nul.ts',
      'scripts/COM1.js',
      'scripts/lpt9/x.mjs',
      'scripts/a*b.ts',
      'scripts/a"b.ts',
      'scripts/a<b>.ts',
      'scripts/a|b.ts',
    ];
    for (const p of bad) {
      expect(isWritablePath(p), p).toBe(false);
      expect(isScriptPath(p), p).toBe(false);
    }
    for (const p of ['scripts/heli.ts', 'scripts/minigames/heli.v2.ts', 'scripts/console.ts', 'scripts/con-fig.ts']) {
      expect(isWritablePath(p), p).toBe(true);
      expect(isScriptPath(p), p).toBe(true);
    }
    for (const seg of ['....', 'a.', 'a ', 'con', 'aux.json', 'Prn', '', '.', '..'])
      expect(isPortableSegment(seg), seg).toBe(false);
    // `resolveInside` vale para TODO caminho (seções, dados, mídia)
    const base = join(root, 'local', 'demo');
    for (const rel of ['chapters/..../x.json', 'data/con.json', 'assets/a ./b.png'])
      expect(resolveInside(base, rel), rel).toBeNull();
    expect(resolveInside(base, 'chapters/demo/main.json')).toBe(join(base, 'chapters', 'demo', 'main.json'));
    // pelo servidor: nada é gravado
    const put = await at('/__vnbobo/local/demo/fs/scripts/..../x.ts', {
      method: 'PUT',
      body: 'export {};\n',
      headers: W,
    });
    expect(put.status).toBeGreaterThanOrEqual(400);
    expect(existsSync(join(root, 'local', 'demo', 'scripts', '....'))).toBe(false);
  });
});

describe('rota de exemplo scripts-route.ts (L01 i)', () => {
  it('montada no servidor do repositório: GET status responde; o resto = 501; escrita sem guarda = 403', async () => {
    const s = await at('/__vnbobo/scripts/status');
    expect(s.status).toBe(200);
    // L10 (W13 onda 2): a rota de verdade substituiu o exemplo vazio — `ready: true` (test/scripts-route.test.ts)
    expect(((await s.json()) as { ready: boolean }).ready).toBe(true);
    expect((await at('/__vnbobo/scripts/build/heli')).status).toBe(501);
    expect((await at('/__vnbobo/scripts/build', { method: 'POST' })).status).toBe(403);
    expect((await at('/__vnbobo/scripts/build', { method: 'POST', headers: W })).status).toBe(501);
  });

  it('montada na entrada do pacote PORTÁTIL (a mesma lista do servidor)', () => {
    const entry = entrySource();
    expect(entry).toMatch(/scripts-route\.ts/);
    expect(entry).toMatch(/publish-route\.ts/);
    expect(entry).toMatch(/preview-route\.ts/);
  });
});
