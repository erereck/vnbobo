/**
 * Apoio dos testes da publicação com 1 clique (F7, `dev/deploy-route.ts`): um "repositório" temporário com o player
 * FALSO e a fixture SINTÉTICA do formato (o molde de `publish-route.test.ts`), as hospedagens FALSAS do
 * `@vnbobo/deploy/testing` em `127.0.0.1` (GitHub REST + remoto git + site "no ar") e o servidor do editor de verdade
 * (`createProjectMiddleware`) com a rota do Publicar e a da publicação com 1 clique montadas como o despachante as monta
 * (`/__vnbobo/publish/…` e `/__vnbobo/deploy/…`).
 *
 * Nada aqui fala com a internet nem usa token de verdade (o canário é sintético).
 */
import { cpSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { createServer, type Server } from 'node:http';
import type { AddressInfo } from 'node:net';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import {
  fakeGitHub,
  fakeGitRemote,
  fakeLiveSite,
  testDeployContext,
  type FakeGitHub,
  type FakeGitHubOptions,
  type FakeGitRemote,
  type FakeGitRemoteOptions,
  type FakeHost,
  type TestDeployContext,
} from '@vnbobo/deploy/testing';
import { createDeployRoute, mappedLive, type DeployRouteDeps } from '../dev/deploy-route.ts';
import { createProjectMiddleware } from '../dev/project-server.ts';
import { createPublishRoute } from '../dev/publish-route.ts';
import { createDeployClient, type DeployClient } from '../src/deploy/client.ts';
import { createPublishClient, type PublishClient } from '../src/publish/client.ts';
import { FIXTURE_DIR } from './support.ts';

export const OWNER = 'fulano-teste';
export const REPO = 'jogo-teste';
export const SITE_URL = `https://${OWNER}.github.io/${REPO}/`;

const SW = (idx: string, man: string): string =>
  `define(["./workbox-x"],function(e){e.precacheAndRoute([{url:"manifest.webmanifest",revision:"${man}"},{url:"index.html",revision:"${idx}"}],{})});\n`;

/** Player falso com o que o build precisa (marcador do head, manifest, sw.js). */
export function fakePlayer(dir: string): string {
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

export interface TempRepo {
  readonly root: string;
  readonly projects: string;
  readonly fixtures: string;
  /** Copia a fixture sintética para `local/projects/<id>`. */
  addProject(id: string): string;
  cleanup(): void;
}

/** "Repositório" temporário: `packages/player` (com o dist falso) + `local/projects` + exemplos. */
export function tempRepo(prefix = 'vnbobo-d2-'): TempRepo {
  const root = mkdtempSync(join(tmpdir(), prefix));
  mkdirSync(join(root, 'packages', 'player'), { recursive: true });
  writeFileSync(join(root, 'packages', 'player', 'package.json'), '{"name":"@vnbobo/player"}');
  fakePlayer(join(root, 'packages', 'player', 'dist'));
  const projects = join(root, 'local', 'projects');
  const fixtures = join(root, 'fixture');
  mkdirSync(projects, { recursive: true });
  cpSync(FIXTURE_DIR, join(fixtures, 'minimal'), { recursive: true });
  return {
    root,
    projects,
    fixtures,
    addProject(id) {
      const dir = join(projects, id);
      cpSync(FIXTURE_DIR, dir, { recursive: true });
      return dir;
    },
    cleanup: () => rmSync(root, { recursive: true, force: true, maxRetries: 5, retryDelay: 100 }),
  };
}

export interface FakeHosts {
  readonly github: FakeGitHub;
  readonly git: FakeGitRemote;
  readonly live: FakeHost;
  /** Contexto do `@vnbobo/deploy` preso às falsas (espera instantânea e contada; "no ar" pelo site falso). */
  readonly ctx: TestDeployContext;
  close(): Promise<void>;
}

/** GitHub + remoto git + site "no ar" FALSOS (o remoto: receptor em JS por padrão — rápido e sem Git). */
export async function fakeHosts(
  opts: { git?: FakeGitRemoteOptions; github?: Omit<FakeGitHubOptions, 'git'> } = {},
): Promise<FakeHosts> {
  const git = await fakeGitRemote({ backend: 'js', owner: OWNER, repo: REPO, ...opts.git });
  const github = await fakeGitHub({ buildPolls: 0, ...opts.github, git });
  const live = await fakeLiveSite({ from: git });
  const base = testDeployContext({ github, git });
  const ctx: TestDeployContext = { ...base, live: mappedLive({ [SITE_URL]: live.url }) };
  return {
    github,
    git,
    live,
    ctx,
    close: async () => {
      await Promise.all([github.close(), git.close(), live.close()]);
    },
  };
}

export interface RunningEditor {
  readonly base: string;
  readonly deploy: DeployClient;
  readonly publish: PublishClient;
  /** Corpo de TODAS as respostas do servidor (o canário varre). */
  readonly bodies: string[];
  /** O que o servidor registrou (`log`). */
  readonly logs: string[];
  close(): Promise<void>;
}

/**
 * O servidor do editor (o de verdade) com a rota do Publicar e a rota da publicação com 1 clique (`/__vnbobo/deploy/…`)
 * desta configuração (o despachante nega a escrita sem a guarda antes de chegar a elas). O `fetch` do cliente faz o que
 * o navegador faz: manda o `Origin` do próprio editor nos POST.
 */
export async function serveEditor(opts: {
  repo: TempRepo;
  deploy: DeployRouteDeps;
  cacheDir?: string;
}): Promise<RunningEditor> {
  const logs: string[] = [];
  const bodies: string[] = [];
  const mw = createProjectMiddleware({
    repoRoot: opts.repo.root,
    roots: { local: opts.repo.projects, fixture: opts.repo.fixtures },
    cacheDir: opts.cacheDir ?? join(opts.repo.root, 'editor-cache'),
    variants: false,
    noRouteFiles: true,
    routes: [createPublishRoute({ openPath: () => undefined }), createDeployRoute(opts.deploy)],
    log: (m) => logs.push(m),
  });
  const server: Server = createServer((req, res) =>
    mw(req, res, () => {
      res.statusCode = 404;
      res.end('fora');
    }),
  );
  await new Promise<void>((done) => server.listen(0, '127.0.0.1', done));
  const base = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
  const fetcher = (async (input: string | URL, init?: RequestInit) => {
    const method = (init?.method ?? 'GET').toUpperCase();
    const headers = new Headers(init?.headers);
    if (method !== 'GET' && method !== 'HEAD') headers.set('origin', base);
    const r = await fetch(`${base}${String(input)}`, { ...init, headers });
    // guarda o corpo (o canário varre) e devolve uma resposta igual
    const buf = new Uint8Array(await r.arrayBuffer());
    bodies.push(Buffer.from(buf).toString('utf8'));
    return new Response(buf, { status: r.status, headers: r.headers });
  }) as typeof fetch;
  return {
    base,
    deploy: createDeployClient(fetcher),
    publish: createPublishClient(fetcher),
    bodies,
    logs,
    close: () => new Promise<void>((done) => server.close(() => done())),
  };
}

/** Muda o 1º texto (run) do 1º slide com texto da seção — "editar 1 texto". */
export function editFirstText(sectionFile: string, suffix: string): void {
  const sec = JSON.parse(readFileSync(sectionFile, 'utf8')) as unknown;
  let done = false;
  const walk = (x: unknown): void => {
    if (done || !x || typeof x !== 'object') return;
    if (Array.isArray(x)) {
      for (const y of x) walk(y);
      return;
    }
    const o = x as Record<string, unknown>;
    if (Array.isArray(o['runs'])) {
      const run = (o['runs'] as Record<string, unknown>[]).find((r) => typeof r['text'] === 'string');
      if (run) {
        run['text'] = `${String(run['text'])}${suffix}`;
        done = true;
        return;
      }
    }
    for (const v of Object.values(o)) walk(v);
  };
  walk(sec);
  if (!done) throw new Error('nenhum texto na seção');
  writeFileSync(sectionFile, JSON.stringify(sec, null, 2));
}
