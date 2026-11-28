/**
 * Servidores da CLI — dono: T11 CLI (`src/server.ts`, `src/server-preview.ts`).
 * Servidor estático genérico (subcaminho como no GitHub Pages, `Range`, recusa de `..`) e a
 * prévia (`/game/*` ao vivo da pasta do projeto, `build.json` sintetizado, variantes sob demanda),
 * com e sem o Vite. Projeto SINTÉTICO (fixture `minimal` numa pasta temporária).
 */
import { cpSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { afterAll, describe, expect, it } from 'vitest';
import {
  sectionChunkIndex,
  validateBuildManifest,
  validateProject,
  validateSectionFile,
  type BuildManifest,
  type Project,
  type SectionFile,
} from '@vnbobo/format';
import type { IncomingMessage, ServerResponse } from 'node:http';
import { REPO_ROOT, vnboboPaths, type VnboboPaths } from '../src/index.ts';
import { resolveInside, serveStatic } from '../src/server.ts';
import { createFsGuard, previewFsAllow, startPreviewServer } from '../src/server-preview.ts';
import { previewCommand } from '../src/commands/preview.ts';

const FIXTURE = resolve(REPO_ROOT, 'packages/format/fixtures/minimal');
const roots: string[] = [];
afterAll(() => {
  for (const r of roots) rmSync(r, { recursive: true, force: true });
});

function makeRoot(): { root: string; paths: VnboboPaths; dir: string } {
  const root = mkdtempSync(join(tmpdir(), 'vnbobo-srv-'));
  roots.push(root);
  const paths = vnboboPaths(root);
  const dir = join(paths.projects, 'minimal');
  cpSync(FIXTURE, dir, { recursive: true });
  return { root, paths, dir };
}

const get = async (
  url: string,
  init?: RequestInit,
): Promise<{ status: number; type: string; body: Buffer; headers: Headers }> => {
  const r = await fetch(url, init);
  return {
    status: r.status,
    type: r.headers.get('content-type') ?? '',
    body: Buffer.from(await r.arrayBuffer()),
    headers: r.headers,
  };
};

describe('servidor estático (T11)', () => {
  it('resolveInside recusa sair da pasta', () => {
    const root = resolve('/srv/site');
    expect(resolveInside(root, 'game/build.json')).toBe(join(root, 'game', 'build.json'));
    expect(resolveInside(root, '../segredo')).toBeNull();
    expect(resolveInside(root, '..%2F..%2Fsegredo')).toBeNull();
    expect(resolveInside(root, 'a\\..\\..\\b')).toBeNull();
    expect(resolveInside(root, 'C:/Windows')).toBeNull();
    expect(resolveInside(root, '%E0%A4%A')).toBeNull();
  });

  it('subcaminho (GitHub Pages), index.html, Range, 404, 403, cache por tipo', async () => {
    const dir = mkdtempSync(join(tmpdir(), 'vnbobo-static-'));
    roots.push(dir);
    mkdirSync(join(dir, 'game', 'media'), { recursive: true });
    mkdirSync(join(dir, 'assets'));
    writeFileSync(join(dir, 'index.html'), '<!doctype html><title>x</title>');
    writeFileSync(join(dir, 'assets', 'index-abc.js'), 'console.log(1)');
    writeFileSync(join(dir, 'game', 'media', 'a.mp3'), Buffer.from('0123456789'));
    writeFileSync(join(dir, 'game', 'build.json'), '{}');
    const s = await serveStatic(dir, { port: 0, base: '/subteste/' });
    try {
      expect(s.url).toMatch(/^http:\/\/127\.0\.0\.1:\d+\/subteste\/$/);
      const idx = await get(s.url);
      expect(idx.status).toBe(200);
      expect(idx.type).toContain('text/html');
      const redirect = await fetch(s.url.slice(0, -1), { redirect: 'manual' });
      expect(redirect.status).toBe(301);
      expect(redirect.headers.get('location')).toBe('/subteste/');
      const js = await get(`${s.url}assets/index-abc.js`);
      expect(js.type).toContain('text/javascript');
      expect(js.headers.get('cache-control')).toContain('immutable');
      expect((await get(`${s.url}game/build.json`)).headers.get('cache-control')).toBe('no-cache');
      const part = await get(`${s.url}game/media/a.mp3`, { headers: { Range: 'bytes=2-5' } });
      expect(part.status).toBe(206);
      expect(part.body.toString()).toBe('2345');
      expect(part.headers.get('content-range')).toBe('bytes 2-5/10');
      const tail = await get(`${s.url}game/media/a.mp3`, { headers: { Range: 'bytes=-3' } });
      expect(tail.body.toString()).toBe('789');
      expect((await get(`${s.url}game/media/a.mp3`, { headers: { Range: 'bytes=20-' } })).status).toBe(416);
      expect((await get(`${s.url}nada.html`)).status).toBe(404);
      expect((await get(s.url.replace('/subteste/', '/outro/'))).status).toBe(404);
      expect((await get(`${s.url}..%2F..%2Fsegredo`)).status).toBe(403);
      expect((await get(s.url, { method: 'POST' })).status).toBe(405);
    } finally {
      await s.close();
    }
  });
});

describe('prévia (T11)', () => {
  it('sem Vite: /game/* ao vivo — project.json, build.json sintetizado, pedaços, variante, fontes, mídia', async () => {
    const { paths, dir } = makeRoot();
    // um áudio para conferir a mídia bruta com Range
    const p = JSON.parse(readFileSync(join(dir, 'project.json'), 'utf8')) as Project;
    const mp3 = Buffer.concat([Buffer.from('ID3'), Buffer.alloc(64, 1)]);
    writeFileSync(join(dir, 'assets', 'aaaaaaaaaaaaaaaa.mp3'), mp3);
    p.assets['aaaaaaaaaaaaaaaa'] = {
      kind: 'audio',
      mime: 'audio/mpeg',
      file: 'assets/aaaaaaaaaaaaaaaa.mp3',
      bytes: mp3.length,
      originalName: 'som.mp3',
      origin: [{ file: 'fixture.pptx' }],
    };
    writeFileSync(join(dir, 'project.json'), JSON.stringify(p));
    const s = await startPreviewServer('minimal', { paths, player: 'none', port: 0 });
    try {
      const base = `${s.url}game/`;
      const project = await get(`${base}project.json`);
      expect(project.status).toBe(200);
      expect(validateProject(JSON.parse(project.body.toString())).ok).toBe(true);
      const mres = await get(`${base}build.json`);
      const manifest = JSON.parse(mres.body.toString()) as BuildManifest;
      expect(validateBuildManifest(manifest).ok).toBe(true);
      expect(manifest.sections).toEqual({ 'demo/main': ['chapters/demo/main.0.json'] });
      expect(manifest.media['aaaaaaaaaaaaaaaa']?.file).toBe('asset/aaaaaaaaaaaaaaaa');
      const keys = Object.keys(manifest.images);
      expect(keys.length).toBeGreaterThan(0);
      // pedaço: mesmo formato do build (sem origin de objeto)
      const chunk = JSON.parse((await get(`${base}chapters/demo/main.0.json`)).body.toString()) as SectionFile;
      expect(validateSectionFile(chunk).ok).toBe(true);
      expect(chunk.slides).toHaveLength(4);
      for (const sl of chunk.slides)
        expect(sectionChunkIndex(p.chapters[0]!.sections[0]!, sl.id, manifest.chunkSlides)).toBe(0);
      expect(JSON.stringify(chunk.slides.flatMap((x) => x.objects))).not.toContain('"origin"');
      // variante sob demanda (WebP/JPEG/PNG de verdade, com o MIME certo)
      const v = await get(`${base}${manifest.images[keys[0]!]!.file}`);
      expect(v.status).toBe(200);
      expect(v.type).toMatch(/^image\//);
      expect(v.body.length).toBeGreaterThan(20);
      if (v.type === 'image/webp') expect(v.body.subarray(0, 4).toString()).toBe('RIFF');
      expect((await get(`${base}variant/ffffffffffffffff`)).status).toBe(404);
      // fontes livres
      const css = await get(`${base}${manifest.fontsCss}`);
      expect(css.status).toBe(200);
      expect(css.body.toString()).toContain('@font-face');
      const woff = /url\("?([^")]+\.woff2)"?\)/.exec(css.body.toString())?.[1];
      expect(woff).toBeTruthy();
      expect((await get(`${base}fonts/${woff}`)).status).toBe(200);
      // mídia bruta com Range
      const a = await get(`${base}asset/aaaaaaaaaaaaaaaa`, { headers: { Range: 'bytes=0-2' } });
      expect(a.status).toBe(206);
      expect(a.body.toString()).toBe('ID3');
      expect(a.type).toBe('audio/mpeg');
      // 404 e fora de /game/
      expect((await get(`${base}nada.json`)).status).toBe(404);
      expect((await get(`${base}../project.json`)).status).toBe(404);
      expect((await get(`${s.url}index.html`)).status).toBe(404);
      // ao vivo: editar o project.json reflete no próximo pedido
      p.title = 'Título novo';
      writeFileSync(join(dir, 'project.json'), JSON.stringify(p));
      const again = JSON.parse((await get(`${base}project.json`)).body.toString()) as Project;
      expect(again.title).toBe('Título novo');
    } finally {
      await s.close();
    }
  }, 30_000); // W9 (pedido 7 da P04): 2,2 s sozinho; estourava os 5 s com a máquina carregada

  it('projeto inválido: 500 com a mensagem (não derruba o servidor); ausente: erro ao subir', async () => {
    const { paths, dir } = makeRoot();
    const s = await startPreviewServer('minimal', { paths, player: 'none', port: 0 });
    try {
      writeFileSync(join(dir, 'project.json'), '{"format":"novelo/1"}');
      const r = await get(`${s.url}game/build.json`);
      expect(r.status).toBe(500);
      expect(r.body.toString()).toMatch(/project\.json inválido/);
    } finally {
      await s.close();
    }
    await expect(startPreviewServer('nada', { paths, player: 'none', port: 0 })).rejects.toThrow(/vnbobo import/);
  });

  it('com o Vite (player de verdade): index.html com o título do jogo e /game/* pelo middleware', async () => {
    const { paths } = makeRoot();
    const s = await startPreviewServer('minimal', {
      paths,
      port: 0,
      playerRoot: join(REPO_ROOT, 'packages', 'player'),
    });
    try {
      const html = await get(s.url);
      expect(html.status).toBe(200);
      expect(html.body.toString()).toContain('<title>Projeto mínimo (fixture)</title>');
      expect(html.body.toString()).toContain('property="og:title"');
      const m = await get(`${s.url}game/build.json`);
      expect(m.status).toBe(200);
      expect(validateBuildManifest(JSON.parse(m.body.toString())).ok).toBe(true);
      // o módulo de entrada do player continua servido (fs.allow restrito não quebra o player)
      const entry = /<script[^>]+src="([^"]+)"/.exec(html.body.toString())?.[1];
      expect(entry).toBeDefined();
      expect((await get(new URL(entry!, s.url).href)).status).toBe(200);
    } finally {
      await s.close();
    }
  }, 60_000);

  it('Vite: /@fs/ NÃO serve local/ (catálogo, análise, projetos) nem a raiz do repositório — só player/packages/node_modules', async () => {
    const { paths } = makeRoot();
    // um "catálogo privado" na raiz de dados desta prévia
    mkdirSync(paths.local, { recursive: true });
    writeFileSync(paths.catalog, '{"segredo":"C:/Users/fulano/Jogos/x.pptm"}');
    const s = await startPreviewServer('minimal', {
      paths,
      port: 0,
      playerRoot: join(REPO_ROOT, 'packages', 'player'),
    });
    try {
      const fs = (abs: string): string => `${s.url}@fs/${encodeURI(abs.split('\\').join('/').replace(/^\//, ''))}`;
      const allow = (s.fsAllow ?? []).map((d) => resolve(d).toLowerCase());
      expect(allow).not.toContain(resolve(REPO_ROOT).toLowerCase()); // o padrão do Vite seria a raiz
      expect(allow).toContain(join(REPO_ROOT, 'packages').toLowerCase());
      for (const blocked of [
        paths.catalog,
        join(paths.projects, 'minimal', 'project.json'),
        join(REPO_ROOT, 'package.json'),
        join(REPO_ROOT, 'local', 'games.json'),
      ]) {
        const r = await get(fs(blocked));
        expect(r.status, blocked).toBe(403);
        expect(r.body.toString()).not.toContain('fulano');
        expect(r.body.toString()).not.toMatch(/Users/); // a página 403 do Vite listaria os caminhos
      }
      // URLs "espertas" também
      const enc = encodeURI(paths.catalog.split('\\').join('/'));
      for (const p of [
        `@fs/${enc}?raw`,
        `@fs/${encodeURI(join(REPO_ROOT, 'packages').split('\\').join('/'))}/../package.json`,
      ])
        expect((await get(`${s.url}${p}`)).status, p).toBe(403);
      expect((await get(fs(join(REPO_ROOT, 'packages', 'player', 'index.html')))).status).toBe(200);
      expect((await get(fs(join(REPO_ROOT, 'node_modules', 'vite', 'package.json')))).status).toBe(200);
    } finally {
      await s.close();
    }
  }, 60_000);

  it('guarda da prévia: /@fs/ fora da lista → 403 curto; /__open-in-editor só da própria máquina', () => {
    const root = resolve('/repo');
    const guard = createFsGuard(
      previewFsAllow(join(root, 'packages', 'player'), root, join(root, 'local', '.cache', 'vp')),
    );
    const run = (url: string, remote = '127.0.0.1'): { status: number; next: boolean } => {
      let status = 0;
      let next = false;
      const res = {
        headersSent: false,
        writeHead: (s: number) => {
          status = s;
          return res;
        },
        end: () => undefined,
      } as unknown as ServerResponse;
      guard({ url, socket: { remoteAddress: remote } } as unknown as IncomingMessage, res, () => (next = true));
      return { status, next };
    };
    const p = (rel: string): string => `/@fs/${join(root, rel).split('\\').join('/').replace(/^\//, '')}`;
    expect(run(p('packages/player/src/main.ts'))).toEqual({ status: 0, next: true });
    expect(run(p('node_modules/vite/x.js'))).toEqual({ status: 0, next: true });
    expect(run(p('local/.cache/vp/deps/a.js'))).toEqual({ status: 0, next: true });
    expect(run(p('local/games.json')).status).toBe(403);
    expect(run(p('local/.cache/assets/x.webp')).status).toBe(403);
    expect(run(p('packages/../local/games.json')).status).toBe(403);
    expect(run(p('packages/%2e%2e/local/games.json')).status).toBe(403);
    expect(run(p('package.json')).status).toBe(403);
    expect(run('/src/main.ts')).toEqual({ status: 0, next: true });
    expect(run('/__open-in-editor?file=x', '192.168.0.10').status).toBe(403);
    expect(run('/__open-in-editor?file=x', '127.0.0.1').next).toBe(true);
  });

  it('previewCommand: imprime os endereços e encerra pelo sinal', async () => {
    const { paths } = makeRoot();
    const lines: string[] = [];
    const ctrl = new AbortController();
    const done = previewCommand(
      'minimal',
      { out: (l) => lines.push(l), err: (l) => lines.push(l) },
      { paths, player: 'none', port: 0, signal: ctrl.signal },
    );
    for (let i = 0; i < 100 && !lines.some((l) => l.includes('Ctrl+C')); i++)
      await new Promise((r) => setTimeout(r, 20));
    expect(lines.join('\n')).toMatch(/Prévia de minimal: http:\/\/127\.0\.0\.1:\d+\//);
    expect(lines.join('\n')).toMatch(/\?dev=1/);
    ctrl.abort();
    expect(await done).toBe(0);
    expect(lines.at(-1)).toBe('Prévia encerrada.');
  });
});
