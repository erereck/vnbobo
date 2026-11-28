// @vitest-environment node
/**
 * Rota de PUBLICAR (E13, `dev/publish-route.ts`) de ponta a ponta pelo HTTP do servidor local de verdade
 * (`createProjectMiddleware`) e pelo cliente do editor (`src/publish/client.ts`), com o BUILD DA CLI de
 * verdade (`buildSite`) sobre a fixture SINTÉTICA num "repositório" temporário (player falso — o mesmo
 * molde dos testes da CLI). Confere: progresso em NDJSON; site no lugar certo (repositório × pacote
 * portátil × exemplo); "Testar no navegador" (servidor estático) serve o site; o .zip tem os MESMOS bytes
 * do site; link quebrado avisa e não bloqueia (o projeto do autor não muda); patch do autor não aplicado
 * recusa com o motivo, os do editor não; versão do conteúdo; guardas (403/404/409).
 */
import { createHash } from 'node:crypto';
import {
  cpSync,
  existsSync,
  mkdirSync,
  mkdtempSync,
  readdirSync,
  readFileSync,
  rmSync,
  statSync,
  utimesSync,
  writeFileSync,
} from 'node:fs';
import { createServer, type Server } from 'node:http';
import type { AddressInfo } from 'node:net';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { unzipSync } from 'fflate';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { createProjectMiddleware } from '../dev/project-server.ts';
import {
  CliMissingError,
  createPublishRoute,
  friendlyBlocker,
  listSiteFiles,
  refusalOf,
  workDirFor,
} from '../dev/publish-route.ts';
import { createPublishClient, type PublishClient } from '../src/publish/client.ts';
import type { PublishEvent } from '../src/publish/protocol.ts';
import { checkHosts, siteStats } from '@vnbobo/deploy/limits';
import { FIXTURE_DIR, LOCAL_PROJECTS, REPO_ROOT } from './support.ts';

const SW = (idx: string, man: string): string =>
  `define(["./workbox-x"],function(e){e.precacheAndRoute([{url:"manifest.webmanifest",revision:"${man}"},{url:"index.html",revision:"${idx}"}],{})});\n`;

/** Player falso com o que o build precisa (marcador do head, manifest, sw.js). */
function fakePlayer(dir: string): string {
  mkdirSync(join(dir, 'assets'), { recursive: true });
  writeFileSync(
    join(dir, 'index.html'),
    `<!doctype html>\n<html lang="pt-BR">\n  <head>\n    <meta charset="UTF-8" />\n    <title>VNbobo</title>\n    <!--vnbobo:head-->\n    <script type="module" crossorigin src="./assets/index-abc.js"></script>\n  <link rel="manifest" href="./manifest.webmanifest"></head>\n  <body><div id="app"></div></body>\n</html>\n`,
  );
  writeFileSync(join(dir, 'assets', 'index-abc.js'), 'console.log("player");\n');
  writeFileSync(
    join(dir, 'manifest.webmanifest'),
    JSON.stringify({ name: 'VNbobo', short_name: 'VNbobo', start_url: './', display: 'fullscreen', icons: [] }),
  );
  writeFileSync(join(dir, 'sw.js'), SW('a'.repeat(32), 'b'.repeat(32)));
  return dir;
}

interface Running {
  base: string;
  client: PublishClient;
  close(): Promise<void>;
  opened: { path: string; select: boolean }[];
}

async function serve(opts: {
  repoRoot: string;
  local: string;
  fixture: string;
  playerDist?: string;
  cacheDir?: string;
  /**
   * Pasta de cache do SERVIDOR (o `--cache` do lançador; padrão `<repoRoot>/editor-cache`, que só serve para um
   * repositório TEMPORÁRIO). Com o repositório DE VERDADE passe uma pasta privada: `<repo>/editor-cache` ficava fora
   * do `.gitignore` e recebia as imagens do JANTAR (arquiteto de plantão, W7).
   */
  serverCacheDir?: string;
  assetRoots?: { local: string };
  removeDir?: (dir: string) => Promise<void>;
}): Promise<Running> {
  const opened: { path: string; select: boolean }[] = [];
  const mw = createProjectMiddleware({
    repoRoot: opts.repoRoot,
    roots: { local: opts.local, fixture: opts.fixture },
    cacheDir: opts.serverCacheDir ?? join(opts.repoRoot, 'editor-cache'),
    variants: false,
    noRouteFiles: true,
    ...(opts.playerDist ? { playerDist: opts.playerDist } : {}),
    ...(opts.assetRoots ? { assetRoots: opts.assetRoots } : {}),
    routes: [
      createPublishRoute({
        openPath: (path, select) => opened.push({ path, select }),
        ...(opts.cacheDir ? { cacheDir: opts.cacheDir } : {}),
        ...(opts.removeDir ? { removeDir: opts.removeDir } : {}),
      }),
    ],
    log: () => undefined,
  });
  const server: Server = createServer((req, res) =>
    mw(req, res, () => {
      res.statusCode = 404;
      res.end('fora');
    }),
  );
  await new Promise<void>((done) => server.listen(0, '127.0.0.1', done));
  const base = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
  const fetcher = ((input: string | URL, init?: RequestInit) => fetch(`${base}${String(input)}`, init)) as typeof fetch;
  return {
    base,
    client: createPublishClient(fetcher),
    opened,
    close: () => new Promise<void>((done) => server.close(() => done())),
  };
}

const sha = (path: string): string => createHash('sha256').update(readFileSync(path)).digest('hex');
function treeHash(dir: string): Record<string, string> {
  const out: Record<string, string> = {};
  const walk = (abs: string, rel: string): void => {
    for (const e of readdirSync(abs, { withFileTypes: true })) {
      const r = rel ? `${rel}/${e.name}` : e.name;
      if (e.isDirectory()) walk(join(abs, e.name), r);
      else out[r] = sha(join(abs, e.name));
    }
  };
  walk(dir, '');
  return out;
}

async function publish(client: PublishClient, root: 'local' | 'fixture', id: string): Promise<PublishEvent[]> {
  const events: PublishEvent[] = [];
  await client.build({ root, id }, (e) => events.push(e));
  return events;
}

const W = { 'x-vnbobo-editor': '1' };

let repo = '';
let running: Running;

beforeAll(async () => {
  // "repositório" falso: packages/player (com o dist) + local/projects + exemplos
  repo = mkdtempSync(join(tmpdir(), 'vnbobo-e13-repo-'));
  writeFileSync(join(repo, 'packages-marker'), '');
  mkdirSync(join(repo, 'packages', 'player'), { recursive: true });
  writeFileSync(join(repo, 'packages', 'player', 'package.json'), '{"name":"@vnbobo/player"}');
  fakePlayer(join(repo, 'packages', 'player', 'dist'));
  const projects = join(repo, 'local', 'projects');
  cpSync(FIXTURE_DIR, join(projects, 'demo'), { recursive: true });
  cpSync(FIXTURE_DIR, join(repo, 'fixture', 'minimal'), { recursive: true });
  running = await serve({ repoRoot: repo, local: projects, fixture: join(repo, 'fixture') });
}, 120_000);

afterAll(async () => {
  await running?.close();
  rmSync(repo, { recursive: true, force: true });
});

describe('publicar pelo servidor local (repositório)', () => {
  it('build com progresso em NDJSON → site em local/dist/<id>; status, testar, .zip idêntico, abrir pasta', async () => {
    const t = { root: 'local' as const, id: 'demo' };
    const before = await running.client.status(t);
    expect(before).toMatchObject({ built: false, readOnly: false, building: false });
    expect(before.outDir).toBe(join(repo, 'local', 'dist', 'demo'));

    const t0 = performance.now();
    const events = await publish(running.client, 'local', 'demo');
    const ms = performance.now() - t0;
    const steps = events.filter((e) => e.t === 'step').map((e) => (e.t === 'step' ? e.step : ''));
    expect(steps[0]).toBe('prepare');
    expect(steps).toContain('verify');
    expect(steps).toContain('assets');
    expect(events.filter((e) => e.t === 'log').length).toBeGreaterThan(2);
    const last = events.at(-1)!;
    expect(last.t, JSON.stringify(last)).toBe('done');
    if (last.t !== 'done') return;
    const r = last.result;
    const out = join(repo, 'local', 'dist', 'demo');
    expect(r.outDir).toBe(out);
    expect(r.neutralized).toEqual([]);
    expect(r.notes.some((n) => /relatório do projeto/.test(n))).toBe(false);
    const files = listSiteFiles(out);
    expect(r.files).toEqual(files);
    for (const must of ['index.html', 'game/build.json', 'game/project.json', 'PUBLICAR.md', '.nojekyll'])
      expect(files.map((f) => f.path)).toContain(must);
    console.log(`[E13] publicar a fixture (rota + build da CLI): ${ms.toFixed(0)} ms, ${files.length} arquivos`);

    const after = await running.client.status(t);
    expect(after.built).toBe(true);
    expect(after.builtAt).toBe(r.builtAt);

    // "Testar no navegador": servidor estático da CLI, no subcaminho do site (como o GitHub Pages)
    const url = await running.client.serve(t);
    expect(url).toMatch(/^http:\/\/127\.0\.0\.1:\d+\/demo\/$/);
    const page = await fetch(url);
    expect(page.status).toBe(200);
    expect(await page.text()).toMatch(/<title>Projeto mínimo \(fixture\)<\/title>/);
    expect((await fetch(`${url}game/build.json`)).status).toBe(200);
    expect(await running.client.serve(t)).toBe(url); // o mesmo servidor

    // Exportar .zip (F7: o pacote do @vnbobo/deploy): a pasta do site na RAIZ do zip, os mesmos bytes — sem o
    // `game/retained.json` do site (os pedaços da versão anterior não servem num envio que substitui tudo); desde o
    // PE50 o pacote leva um `retained.json` VAZIO no lugar (o player com service worker o pede)
    const zip = await running.client.zip(t);
    expect(zip.path).toBe(`${out}.zip`);
    const zipped = files.filter((f) => f.path !== 'game/retained.json');
    expect(zip.files).toBe(zipped.length + 1);
    const entries = unzipSync(new Uint8Array(readFileSync(zip.path)));
    expect(Object.keys(entries).sort()).toEqual([...zipped.map((f) => f.path), 'game/retained.json'].sort());
    expect(Buffer.from(entries['game/retained.json']!).toString('utf8')).toBe('{"files":[]}');
    for (const f of zipped)
      expect(Buffer.from(entries[f.path]!).equals(readFileSync(join(out, ...f.path.split('/'))))).toBe(true);
    const dl = await fetch(`${running.base}${running.client.zipUrl(t)}`);
    expect(dl.status).toBe(200);
    expect(dl.headers.get('content-type')).toBe('application/zip');
    expect(dl.headers.get('content-disposition')).toMatch(/demo-site\.zip/);
    expect((await dl.arrayBuffer()).byteLength).toBe(statSync(zip.path).size);
    expect((await running.client.status(t)).zip?.bytes).toBe(statSync(zip.path).size);

    await running.client.open(t, 'site');
    await running.client.open(t, 'zip');
    expect(running.opened).toEqual([
      { path: out, select: false },
      { path: `${out}.zip`, select: true },
    ]);
  }, 180_000);

  it('link quebrado AVISA e não bloqueia: sai da versão publicada, o projeto não muda', async () => {
    const dir = join(repo, 'local', 'projects', 'quebrado');
    cpSync(FIXTURE_DIR, dir, { recursive: true });
    const file = join(dir, 'chapters', 'demo', 'main.json');
    const sec = JSON.parse(readFileSync(file, 'utf8')) as {
      slides: { id: string; objects: { id: string; on?: unknown }[] }[];
    };
    sec.slides[0]!.objects.find((o) => o.id === 'demo.s256/3')!.on = {
      click: [{ do: 'goto', slide: 'demo.s999' }],
    };
    writeFileSync(file, JSON.stringify(sec, null, 2));
    const before = treeHash(dir);
    const events = await publish(running.client, 'local', 'quebrado');
    const last = events.at(-1)!;
    expect(last.t, JSON.stringify(last)).toBe('done');
    if (last.t !== 'done') return;
    expect(last.result.neutralized).toEqual([
      { slide: 'demo.s256', object: 'demo.s256/3', what: 'goto', target: 'demo.s999' },
    ]);
    expect(treeHash(dir)).toEqual(before); // nem relatório, nem nada: o build tirou o link só da versão publicada
    const out = join(repo, 'local', 'dist', 'quebrado');
    const chunks = readdirSync(join(out, 'game', 'chapters', 'demo'));
    const published = chunks.map((c) => readFileSync(join(out, 'game', 'chapters', 'demo', c), 'utf8')).join('');
    expect(published).not.toMatch(/demo\.s999/);
    // F7: SEM a pasta-sombra (o build tira o link sozinho — `danglingRefs: 'warning'`): nenhuma cópia de trabalho
    const work = join(repo, 'editor-cache', 'editor', 'publish');
    expect(existsSync(join(repo, 'local', '.cache', 'editor', 'publish'))).toBe(false);
    expect(existsSync(work) ? readdirSync(work).filter((n) => n.startsWith('local-quebrado')) : []).toEqual([]);
  }, 180_000);

  it('patch do AUTOR não aplicado recusa com o motivo; só as correções do editor (patches/editor.json) passam', async () => {
    const patch = (id: string) => ({
      format: 'novelo-patches/1',
      patches: [
        {
          id,
          description: 'teste',
          target: { kind: 'slide', id: 'demo.s256' },
          ops: [{ op: 'set', path: '/name', value: 'Título' }],
        },
      ],
    });
    const autor = join(repo, 'local', 'projects', 'autor');
    cpSync(FIXTURE_DIR, autor, { recursive: true });
    mkdirSync(join(autor, 'patches'));
    writeFileSync(join(autor, 'patches', 'decisoes.json'), JSON.stringify(patch('p1')));
    const refused = (await publish(running.client, 'local', 'autor')).at(-1)!;
    expect(refused.t).toBe('refused');
    if (refused.t === 'refused') {
      expect(refused.refusal.kind).toBe('blocked');
      // para o usuário: frase sem comando de terminal, arquivo interno nem documento interno
      // (a cópia da fixture não tem o relatório da importação para conferir os patches)
      expect(refused.refusal.reasons).toEqual([
        'Não deu para conferir se as correções do jogo original estão neste projeto (o registro da importação falta ou está estragado). Importar o jogo de novo resolve.',
      ]);
      const shown = [refused.refusal.message, ...refused.refusal.reasons].join(' ');
      expect(shown).not.toMatch(/DECISOES|npm run|patches\/|sourceHash|Build recusado/);
      // o texto da CLI fica nos detalhes técnicos (recolhidos na janela)
      expect(refused.refusal.details.join('\n')).toMatch(/patch/);
    }
    expect(existsSync(join(repo, 'local', 'dist', 'autor'))).toBe(false); // nada foi publicado

    const editor = join(repo, 'local', 'projects', 'editado');
    cpSync(FIXTURE_DIR, editor, { recursive: true });
    mkdirSync(join(editor, 'patches'));
    writeFileSync(join(editor, 'patches', 'editor.json'), JSON.stringify(patch('editor-1')));
    const ok = (await publish(running.client, 'local', 'editado')).at(-1)!;
    expect(ok.t, JSON.stringify(ok)).toBe('done');
    if (ok.t === 'done') expect(ok.result.allowed.join(' ')).toMatch(/1 correção\(ões\) feita\(s\) no editor/);
  }, 180_000);

  it('exemplo (fixture): site em local/dist/exemplo-<id>, a pasta do exemplo não muda', async () => {
    const dir = join(repo, 'fixture', 'minimal');
    const before = treeHash(dir);
    const status = await running.client.status({ root: 'fixture', id: 'minimal' });
    expect(status).toMatchObject({ readOnly: true, outDir: join(repo, 'local', 'dist', 'exemplo-minimal') });
    const last = (await publish(running.client, 'fixture', 'minimal')).at(-1)!;
    expect(last.t, JSON.stringify(last)).toBe('done');
    expect(treeHash(dir)).toEqual(before);
    expect(existsSync(join(repo, 'local', 'dist', 'exemplo-minimal', 'index.html'))).toBe(true);
  }, 180_000);

  it('versão do conteúdo: sem site = nada; slide publicado que saiu = subir uma vez', async () => {
    const dir = join(repo, 'local', 'projects', 'versao');
    cpSync(FIXTURE_DIR, dir, { recursive: true });
    const t = { root: 'local' as const, id: 'versao' };
    expect(await running.client.saves(t)).toMatchObject({ published: false, needsBump: false });
    expect((await publish(running.client, 'local', 'versao')).at(-1)?.t).toBe('done');
    expect(await running.client.saves(t)).toMatchObject({ published: true, affectsSaves: false, needsBump: false });
    // tira o slide oculto demo.s258 (do project.json e da seção)
    const pj = join(dir, 'project.json');
    const project = JSON.parse(readFileSync(pj, 'utf8')) as {
      chapters: { sections: { slides: string[]; hidden?: string[] }[] }[];
      contentVersion?: number;
    };
    const s = project.chapters[0]!.sections[0]!;
    s.slides = s.slides.filter((x) => x !== 'demo.s258');
    s.hidden = [];
    writeFileSync(pj, JSON.stringify(project, null, 2));
    const file = join(dir, 'chapters', 'demo', 'main.json');
    const sec = JSON.parse(readFileSync(file, 'utf8')) as { slides: { id: string }[] };
    sec.slides = sec.slides.filter((x) => x.id !== 'demo.s258');
    writeFileSync(file, JSON.stringify(sec, null, 2));
    const impact = await running.client.saves(t);
    expect(impact).toMatchObject({
      published: true,
      affectsSaves: true,
      needsBump: true,
      removedSlides: 1,
      targetVersion: impact.publishedVersion + 1,
    });
    project.contentVersion = impact.publishedVersion + 1;
    writeFileSync(pj, JSON.stringify(project, null, 2));
    expect(await running.client.saves(t)).toMatchObject({ affectsSaves: true, needsBump: false });
    // publica com a versão nova; depois o projeto VOLTA para uma versão menor (gravação velha, arquivo
    // mexido por fora): o editor sobe de novo (`targetVersion`) e, mesmo sem ele, o site nunca regride
    expect((await publish(running.client, 'local', 'versao')).at(-1)?.t).toBe('done');
    const site = (): number =>
      (
        JSON.parse(readFileSync(join(repo, 'local', 'dist', 'versao', 'game', 'project.json'), 'utf8')) as {
          contentVersion: number;
        }
      ).contentVersion;
    const published = site();
    expect(published).toBe(impact.publishedVersion + 1);
    project.contentVersion = 1;
    writeFileSync(pj, JSON.stringify(project, null, 2));
    expect(await running.client.saves(t)).toMatchObject({
      affectsSaves: false,
      needsBump: true,
      targetVersion: published,
    });
    const events = await publish(running.client, 'local', 'versao');
    expect(events.at(-1)?.t).toBe('done');
    // F7: o build mantém a versão do site (antes era a reescrita na pasta-sombra) e a nota sai em pt-BR
    const last = events.at(-1);
    expect(
      last?.t === 'done' && last.result.notes.some((n) => /^Versão do conteúdo mantida em \d+, a do site já/.test(n)),
    ).toBe(true);
    expect(site()).toBe(published);
    // o projeto do autor não muda (só a versão publicada)
    expect((JSON.parse(readFileSync(pj, 'utf8')) as { contentVersion: number }).contentVersion).toBe(1);
  }, 180_000);

  it('guardas: POST sem o cabeçalho do editor = 403; projeto inexistente = 404; build em andamento = 409', async () => {
    const url = `${running.base}/__vnbobo/publish/local/demo`;
    expect((await fetch(`${url}/build`, { method: 'POST' })).status).toBe(403);
    expect((await fetch(`${url}/zip`, { method: 'POST' })).status).toBe(403);
    expect(
      (await fetch(`${url}/open`, { method: 'POST', headers: { ...W, 'sec-fetch-site': 'cross-site' } })).status,
    ).toBe(403);
    expect((await fetch(`${running.base}/__vnbobo/publish/local/nao-existe/status`)).status).toBe(404);
    expect((await fetch(`${running.base}/__vnbobo/publish/outra/demo/status`)).status).toBe(404);
    expect((await fetch(`${url}/qualquer`, { method: 'POST', headers: W })).status).toBe(404);
    const first = fetch(`${url}/build`, { method: 'POST', headers: W });
    // espera a 1ª começar (o status diz) e pede a 2ª
    for (let i = 0; i < 100 && !(await running.client.status({ root: 'local', id: 'demo' })).building; i++)
      await new Promise((d) => setTimeout(d, 20));
    expect((await fetch(`${url}/build`, { method: 'POST', headers: W })).status).toBe(409);
    await (await first).text();
  }, 180_000);
});

describe('a limpeza nunca derruba uma publicação que deu certo', () => {
  it('apagar a cópia de trabalho FALHA (ENOTEMPTY) depois do build: o resultado continua "done", com uma nota', async () => {
    const dir = join(repo, 'local', 'projects', 'limpeza');
    cpSync(FIXTURE_DIR, dir, { recursive: true });
    const file = join(dir, 'chapters', 'demo', 'main.json');
    const sec = JSON.parse(readFileSync(file, 'utf8')) as {
      slides: { id: string; objects: { id: string; on?: unknown }[] }[];
    };
    sec.slides[0]!.objects.find((o) => o.id === 'demo.s256/3')!.on = { click: [{ do: 'goto', slide: 'demo.s998' }] };
    writeFileSync(file, JSON.stringify(sec, null, 2));
    // F7: a cópia de trabalho só existe com os ASSETS noutra pasta (`assetRoots`, como nos roteiros do Edge)
    const assets = join(repo, 'outros-assets');
    cpSync(join(FIXTURE_DIR, 'assets'), join(assets, 'limpeza', 'assets'), { recursive: true });
    const tried: string[] = [];
    const r = await serve({
      repoRoot: repo,
      local: join(repo, 'local', 'projects'),
      fixture: join(repo, 'fixture'),
      assetRoots: { local: assets },
      removeDir: async (d) => {
        tried.push(d);
        throw Object.assign(new Error(`ENOTEMPTY: directory not empty, rmdir '${d}'`), { code: 'ENOTEMPTY' });
      },
    });
    try {
      const events = await publish(r.client, 'local', 'limpeza');
      const last = events.at(-1)!;
      expect(last.t, JSON.stringify(last)).toBe('done');
      expect(events.some((e) => e.t === 'refused')).toBe(false);
      if (last.t === 'done') {
        expect(last.result.neutralized).toHaveLength(1);
        expect(last.result.notes.join(' ')).toMatch(/cópia de trabalho do projeto .* não pôde ser apagada agora/);
      }
      // tentou apagar a pasta DESTE build (única: `<raiz>-<id>-XXXXXX`) e ela ficou para a varredura
      const work = tried.find((d) => /local-limpeza-/.test(d))!;
      expect(work).toBeDefined();
      expect(existsSync(work)).toBe(true);
      rmSync(work, { recursive: true, force: true });
    } finally {
      await r.close();
    }
  }, 180_000);

  it('cada build tem a sua pasta de trabalho; restos com mais de 1 h saem na próxima (sem lançar)', async () => {
    const cache = mkdtempSync(join(tmpdir(), 'vnbobo-e13-work-'));
    try {
      const layout = { cacheDir: cache, root: 'local' as const, id: 'jogo' };
      const a = await workDirFor(layout);
      const b = await workDirFor(layout);
      expect(a).not.toBe(b); // dois servidores publicando o mesmo jogo não apagam a cópia um do outro
      const base = join(cache, 'editor', 'publish');
      const old = join(base, 'local-jogo'); // o nome FIXO de antes, esquecido por uma limpeza que falhou
      mkdirSync(join(old, 'jogo'), { recursive: true });
      const twoHours = Date.now() / 1000 - 2 * 3600;
      utimesSync(old, twoHours, twoHours);
      const c = await workDirFor(layout);
      expect(existsSync(old)).toBe(false);
      expect(existsSync(a) && existsSync(b) && existsSync(c)).toBe(true); // as novas (de outros builds) ficam
      // a remoção que falha não impede criar a pasta
      utimesSync(a, twoHours, twoHours);
      const d = await workDirFor(layout, async () => {
        throw new Error('EBUSY');
      });
      expect(existsSync(d)).toBe(true);
    } finally {
      rmSync(cache, { recursive: true, force: true });
    }
  });

  it('cliente: um "done" vale mesmo com uma recusa depois (servidor antigo recusava pela limpeza)', async () => {
    const lines: unknown[] = [
      { t: 'step', step: 'prepare', label: 'Preparando o projeto' },
      { t: 'done', result: { outDir: 'x', files: [] } },
      { t: 'refused', refusal: { kind: 'error', message: 'ENOTEMPTY', reasons: [], details: [], issues: [] } },
    ];
    const fetcher = (async () =>
      new Response(lines.map((l) => JSON.stringify(l)).join('\n'), {
        headers: { 'content-type': 'application/x-ndjson' },
      })) as unknown as typeof fetch;
    const seen: string[] = [];
    const last = await createPublishClient(fetcher).build({ root: 'local', id: 'x' }, (e) => seen.push(e.t));
    expect(seen).toEqual(['step', 'done', 'refused']);
    expect(last.t).toBe('done');
  });

  it('recusas para quem não programa: o gerador que falta e o erro inesperado (o texto da CLI fica nos detalhes)', () => {
    const missing = refusalOf(new CliMissingError(new Error("Cannot find package '@vnbobo/cli'")));
    expect(missing).toMatchObject({ kind: 'error', reasons: [] });
    expect(missing.message).toMatch(/não tem o gerador de sites/);
    expect(missing.details.join(' ')).toMatch(/Cannot find package/);
    const odd = refusalOf(Object.assign(new Error('Projeto inválido: $.chapters[0]'), { issues: ['a', 'b'] }));
    expect(odd.message).toMatch(/^O gerador de sites parou com um erro/);
    expect(odd.message).not.toMatch(/\$\./);
    expect(odd.details).toEqual(['Projeto inválido: $.chapters[0]', 'a', 'b']);
    for (const kind of ['partial', 'drafts', 'patches', 'outro'])
      expect(friendlyBlocker({ kind, message: 'x (DECISOES #10)' })).not.toMatch(/DECISOES|npm|--/);
    // o motivo do SUB de hoje (texto da CLI, `checkPublishable`)
    expect(
      friendlyBlocker({
        kind: 'patches',
        message:
          '42 de 52 patch(es) obrigatório(s) NÃO aplicado(s): o jogo iria ao ar com o bug do original (DECISOES #10)',
      }),
    ).toBe(
      '42 de 52 correções do jogo original ainda não estão neste projeto: o jogo iria ao ar com os erros que elas corrigem. Elas entram quando o jogo for importado de novo.',
    );
    // PE24: projeto gerado pelo roteiro — "gerado de novo", nunca "importado de novo"
    for (const message of [
      '1 de 2 patch(es) de patches/ mudaram depois da última geração do roteiro: ainda não estão no projeto',
      '1 de 2 patch(es) obrigatório(s) NÃO aplicado(s) na última geração do roteiro: o jogo iria ao ar sem a correção (DECISOES #10)',
      '.vnbobo-roteiro.json ilegível: não dá para conferir se os 2 patch(es) de patches/ foram aplicados na geração',
    ]) {
      const text = friendlyBlocker({ kind: 'patches', message });
      expect(text).toMatch(/gerado de novo a partir do roteiro \(Arquivo › Atualizar do roteiro\)/);
      expect(text).not.toMatch(/importad|DECISOES|vnbobo|--/);
    }
    expect(
      friendlyBlocker({
        kind: 'patches',
        message: '1 de 2 patch(es) de patches/ mudaram depois da última geração do roteiro: ainda não estão no projeto',
      }),
    ).toMatch(/^1 de 2 correções próprias/);
  });
});

describe('publicar no pacote portátil (projetos fora do repositório)', () => {
  it('site em "<pasta de projetos> - publicados/<id>" com o player do pacote', async () => {
    const app = mkdtempSync(join(tmpdir(), 'vnbobo-e13-app-'));
    const data = mkdtempSync(join(tmpdir(), 'vnbobo-e13-docs-'));
    const projects = join(data, 'VNbobo');
    cpSync(FIXTURE_DIR, join(projects, 'meujogo'), { recursive: true });
    const r = await serve({
      repoRoot: app,
      local: projects,
      fixture: join(projects, '.sem-exemplos'),
      playerDist: fakePlayer(join(app, 'app', 'player')),
      cacheDir: join(app, 'cache'),
    });
    try {
      const last = (await publish(r.client, 'local', 'meujogo')).at(-1)!;
      expect(last.t, JSON.stringify(last)).toBe('done');
      if (last.t === 'done') expect(last.result.outDir).toBe(join(data, 'VNbobo - publicados', 'meujogo'));
      expect(existsSync(join(data, 'VNbobo - publicados', 'meujogo', 'index.html'))).toBe(true);
      expect(readFileSync(join(data, 'VNbobo - publicados', 'meujogo', 'assets', 'index-abc.js'), 'utf8')).toMatch(
        /player/,
      );
    } finally {
      await r.close();
      rmSync(app, { recursive: true, force: true });
      rmSync(data, { recursive: true, force: true });
    }
  }, 180_000);
});

const JANTAR = join(LOCAL_PROJECTS, 'jantar');

describe.skipIf(!existsSync(join(JANTAR, 'project.json')))('jogo real (cópia dos JSON; imagens do original)', () => {
  it('JANTAR: publica pela rota com o player e o build reais, fora de local/dist; conferência com as hospedagens', async () => {
    const root = mkdtempSync(join(tmpdir(), 'vnbobo-e13-real-'));
    const projects = join(root, 'projetos');
    // só os JSON (as imagens vêm do original pelo `assetRoots`, como no Edge — `e2e/support.ts`)
    for (const name of readdirSync(JANTAR))
      if (name !== 'assets') cpSync(join(JANTAR, name), join(projects, 'jantar', name), { recursive: true });
    const r = await serve({
      repoRoot: REPO_ROOT,
      local: projects,
      fixture: join(root, 'exemplos'),
      assetRoots: { local: LOCAL_PROJECTS },
      // o cache de sempre do repositório (privado, `local/.cache`), como o lançador sem `--cache` — nunca a raiz
      serverCacheDir: join(REPO_ROOT, 'local', '.cache'),
    });
    try {
      const t0 = performance.now();
      const events = await publish(r.client, 'local', 'jantar');
      const ms = performance.now() - t0;
      const last = events.at(-1)!;
      expect(last.t, JSON.stringify(last).slice(0, 2000)).toBe('done');
      if (last.t !== 'done') return;
      const out = join(root, 'projetos - publicados', 'jantar');
      expect(last.result.outDir).toBe(out);
      const st = siteStats(last.result.files);
      const hosts = checkHosts(last.result.files);
      console.log(
        `[E13] JANTAR pela rota: ${ms.toFixed(0)} ms (carregar a CLI ${last.result.timings['cli']?.toFixed(0)} ms, ` +
          `preparar ${last.result.timings['prepare']?.toFixed(0)} ms, build ${last.result.ms.toFixed(0)} ms), ${st.files} arquivos, ` +
          `${(st.bytes / 1e6).toFixed(1)} MB; ${hosts.map((h) => `${h.host.id}:${h.status}`).join(' ')}; ` +
          `notas: ${last.result.notes.join(' | ')}`,
      );
      expect(last.result.neutralized).toEqual([]);
      expect(hosts.find((h) => h.host.id === 'cloudflare')!.status).toBe('ok');
      expect(existsSync(join(out, 'game', 'build.json'))).toBe(true);
    } finally {
      await r.close();
      rmSync(root, { recursive: true, force: true });
    }
  }, 300_000);
});
