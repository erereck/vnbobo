// @vitest-environment node
/**
 * LANÇADOR (PLANO_F4 E02; `launcher/server.ts`): o servidor mínimo que serve o BUILD do editor com o
 * mesmo servidor de projetos — caminhos sempre dentro do build, rotas do app caem no `index.html`,
 * asset que falta é 404, só GET/HEAD; `/__vnbobo/*` com as guardas de sempre (gravar exige o
 * cabeçalho do editor); 2º lançamento na mesma porta reaproveita o VNbobo aberto; opções da linha de
 * comando.
 */
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterAll, describe, expect, it } from 'vitest';
import {
  isVnboboAt,
  parseLauncherArgs,
  startLauncher,
  vnboboIdentityAt,
  type RunningLauncher,
} from '../launcher/server.ts';
import { defaultProjectsDir, documentsDir } from '../launcher/portable.ts';
import { twoSectionFiles } from './io-support.ts';

const root = mkdtempSync(join(tmpdir(), 'vnbobo-launcher-'));
const dist = join(root, 'dist');
const projects = join(root, 'Projetos');
mkdirSync(join(dist, 'assets'), { recursive: true });
writeFileSync(join(dist, 'index.html'), '<!doctype html><title>VNbobo</title><div id="root"></div>');
writeFileSync(join(dist, 'assets', 'index-AbC123xy.js'), 'console.log(1)');
writeFileSync(join(root, 'segredo.txt'), 'fora do build');
const running: RunningLauncher[] = [];

afterAll(async () => {
  for (const r of running) await r.close();
  rmSync(root, { recursive: true, force: true });
});

async function start(): Promise<RunningLauncher> {
  const r = await startLauncher({
    dist,
    projectsDir: projects,
    port: 0,
    log: () => undefined,
    cacheDir: join(root, 'cache'),
  });
  running.push(r);
  return r;
}

describe('lançador', () => {
  it('serve o build: arquivos, rotas do app → index.html, asset ausente = 404, nada fora do build', async () => {
    const r = await start();
    const base = `http://127.0.0.1:${r.port}`;
    const index = await fetch(`${base}/`);
    expect(index.status).toBe(200);
    expect(index.headers.get('content-type')).toMatch(/text\/html/);
    expect(index.headers.get('cache-control')).toBe('no-cache');
    const js = await fetch(`${base}/assets/index-AbC123xy.js`);
    expect(js.status).toBe(200);
    expect(js.headers.get('cache-control')).toMatch(/immutable/);
    expect((await fetch(`${base}/qualquer/rota`)).status).toBe(200); // rota do app
    expect((await fetch(`${base}/assets/nao-existe.js`)).status).toBe(404);
    expect((await fetch(`${base}/..%2Fsegredo.txt`)).status).toBe(400);
    expect((await fetch(`${base}/%2e%2e/segredo.txt`)).status).not.toBe(200);
    expect((await fetch(`${base}/`, { method: 'POST' })).status).toBe(405);
  });

  it('as rotas /__vnbobo com as guardas: lista os projetos da pasta; gravar sem o cabeçalho = 403', async () => {
    const r = await start();
    const base = `http://127.0.0.1:${r.port}`;
    const dir = join(projects, 'meu-jogo');
    mkdirSync(join(dir, 'chapters', 'demo'), { recursive: true });
    for (const [rel, text] of Object.entries(twoSectionFiles())) writeFileSync(join(dir, ...rel.split('/')), text);
    const list = (await (await fetch(`${base}/__vnbobo/api/projects`)).json()) as { id: string; root: string }[];
    expect(list.map((p) => `${p.root}/${p.id}`)).toEqual(['local/meu-jogo']);
    const put = await fetch(`${base}/__vnbobo/local/meu-jogo/fs/editor.json`, { method: 'PUT', body: '{}' });
    expect(put.status).toBe(403);
    expect(await isVnboboAt(r.port)).toBe(true);
  });

  // W19 (rename): a página do editor aberta ANTES de atualizar o pacote (Novelo) espera o servidor novo pelas rotas e
  // pelo cabeçalho de antes; o lançador de antes procura um Novelo aberto pela rota e pela identidade antigas
  it('rotas e cabeçalho ANTIGOS (/__novelo, X-Novelo-Editor) continuam: ler, gravar e a identidade', async () => {
    const r = await start();
    const base = `http://127.0.0.1:${r.port}`;
    const dir = join(projects, 'jogo-antigo');
    mkdirSync(join(dir, 'chapters', 'demo'), { recursive: true });
    for (const [rel, text] of Object.entries(twoSectionFiles())) writeFileSync(join(dir, ...rel.split('/')), text);
    const list = (await (await fetch(`${base}/__novelo/api/projects`)).json()) as { id: string }[];
    expect(list.map((p) => p.id)).toContain('jogo-antigo');
    expect((await fetch(`${base}/__novelo/local/jogo-antigo/project.json`)).status).toBe(200);
    const put = (header: string) =>
      fetch(`${base}/__novelo/local/jogo-antigo/fs/editor.json`, {
        method: 'PUT',
        headers: { [header]: '1' },
        body: '{"editedBy":"novelo-editor","version":1,"uid":"u-antigo","state":"owned"}',
      });
    expect((await put('X-Outro')).status).toBe(403);
    expect((await put('X-Novelo-Editor')).status).toBeLessThan(300);
    expect((await put('X-VNbobo-Editor')).status).toBeLessThan(300);
    for (const path of ['/__vnbobo/launcher', '/__novelo/launcher']) {
      const id = (await (await fetch(`${base}${path}`)).json()) as Record<string, unknown>;
      expect(id).toMatchObject({ vnbobo: true, novelo: true });
      expect(typeof id['build']).toBe('string');
    }
    expect(await vnboboIdentityAt(r.port)).not.toBeNull();
  });

  it('um Novelo de ANTES do rename aberto na porta (só /__novelo): reconhecido pela sondagem e pela identidade', async () => {
    const { createServer } = await import('node:http');
    const old = createServer((req, res) => {
      if (req.url === '/__novelo/api/projects')
        return void res.writeHead(200, { 'content-type': 'application/json' }).end('[]');
      if (req.url === '/__novelo/launcher')
        return void res
          .writeHead(200, { 'content-type': 'application/json' })
          .end(JSON.stringify({ novelo: true, build: 'b-antigo', dist: 'd-antigo' }));
      res.writeHead(200, { 'content-type': 'text/html' }).end('<!doctype html><title>Novelo</title>');
    });
    await new Promise<void>((ok) => old.listen(0, '127.0.0.1', ok));
    const port = (old.address() as import('node:net').AddressInfo).port;
    try {
      expect(await isVnboboAt(port)).toBe(true);
      expect(await vnboboIdentityAt(port)).toEqual({ build: 'b-antigo', dist: 'd-antigo' });
    } finally {
      await new Promise((ok) => old.close(ok));
    }
  });

  it('2º lançamento na MESMA porta reaproveita o VNbobo aberto (a origem — e o diário — continuam os mesmos)', async () => {
    const first = await start();
    const second = await startLauncher({ dist, projectsDir: projects, port: first.port, log: () => undefined });
    expect(second.reused).toBe(true);
    expect(second.url).toBe(`http://localhost:${first.port}/`);
  });

  it('build ausente = erro claro', async () => {
    await expect(startLauncher({ dist: join(root, 'nada'), projectsDir: projects, port: 0 })).rejects.toThrow(
      /Build do editor não encontrado/,
    );
  });

  it('opções da linha de comando', () => {
    expect(parseLauncherArgs([])).toEqual({ open: true });
    expect(parseLauncherArgs(['--projects', 'C:/P', '--port', '0', '--no-open'])).toEqual({
      projects: 'C:/P',
      port: 0,
      open: false,
    });
    expect(() => parseLauncherArgs(['--port', 'abc'])).toThrow(/--port/);
    expect(() => parseLauncherArgs(['--xyz'])).toThrow(/desconhecida/);
    expect(() => parseLauncherArgs(['--projects'])).toThrow(/Falta/);
  });

  it('pasta de projetos do pacote portátil: Documentos\\VNbobo (fora do pacote)', () => {
    const docs = documentsDir();
    expect(defaultProjectsDir(process.env, () => false)).toBe(join(docs, 'VNbobo'));
    expect(documentsDir({ USERPROFILE: 'C:\\Users\\teste' })).toMatch(/\S/);
  });

  // W19 (rename): quem já tinha jogos em Documentos\Novelo (o nome de antes) continua nela — nada é movido
  it('pasta de projetos: sem Documentos\\VNbobo e COM a antiga Documentos\\Novelo → a antiga; as duas → a nova', () => {
    const docs = documentsDir();
    const only =
      (...names: string[]) =>
      (p: string) =>
        names.some((n) => p === join(docs, n));
    expect(defaultProjectsDir(process.env, only('Novelo'))).toBe(join(docs, 'Novelo'));
    // (as duas com jogos ou a antiga sem jogos → a nova; a nova vazia e a antiga com jogos: w19-rename.test.ts)
    expect(defaultProjectsDir(process.env, only('VNbobo', 'Novelo'), () => false)).toBe(join(docs, 'VNbobo'));
    expect(defaultProjectsDir(process.env, only('VNbobo'))).toBe(join(docs, 'VNbobo'));
  });
});
