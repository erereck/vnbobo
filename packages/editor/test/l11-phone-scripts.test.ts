// @vitest-environment node
/**
 * L11 (PLANO_F6 §2 "Entrada da L11", item 4 — Pedido 4 da L04-B): o "Jogar no Celular" leva os SCRIPTS do projeto.
 *
 * - o editor manda os scripts do autor no `push` SÓ com a confiança do navegador (o painel decide — `PhonePanel.tsx`);
 *   sem eles o manifesto sai sem `scripts` (o player mostra o cartão Vencer/Perder/Pular) — o servidor NUNCA lê
 *   `scripts/` do disco para o celular;
 * - com eles: `build.json` tem `scripts: { <id>: 'scripts/<id>.js' }` (o MESMO contrato do `vnbobo build`) e
 *   `game/scripts/<id>.js` é o JS do empacotador SEGURO da CLI (sem tipos; o texto NÃO gravado do editor vale);
 * - o que não é caminho de script é recusado (422); um script que não empacota fica de fora e o motivo vai ao registro;
 * - o cliente (`phonePush`/`samePayload`) manda de novo quando SÓ o texto de um script muda.
 *
 * Projeto SINTÉTICO (a fixture `logic` do formato, copiada para uma pasta temporária).
 */
import { cpSync, existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { createServer, type Server } from 'node:http';
import type { AddressInfo } from 'node:net';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { validateBuildManifest, type Project } from '@vnbobo/format';
import { afterAll, afterEach, beforeAll, describe, expect, it } from 'vitest';
import { createProjectMiddleware, EDITOR_WRITE_HEADER } from '../dev/project-server.ts';
import { bundlePhoneScripts, createPreviewRoute, pushedScripts, type PreviewRoute } from '../dev/preview-route.ts';
import { createDoc } from '../src/doc/model.ts';
import { phonePush, samePayload } from '../src/preview/phone.ts';
import type { PhoneStart } from '../src/preview/phone-protocol.ts';
import { REPO_ROOT } from './support.ts';

let work: string;
let player: string;
const logs: string[] = [];

beforeAll(() => {
  work = mkdtempSync(join(tmpdir(), 'vnbobo-l11-phone-'));
  player = join(work, 'player');
  mkdirSync(join(player, 'assets'), { recursive: true });
  writeFileSync(
    join(player, 'index.html'),
    '<!doctype html><html><head><title>VNbobo</title><script type="module" src="./assets/app.js"></script></head><body></body></html>',
  );
  writeFileSync(join(player, 'assets', 'app.js'), 'console.log("player")');
  // o projeto: a fixture `logic` (módulo de script `heli` → scripts/heli.ts)
  const dir = join(work, 'projects', 'l11phone');
  cpSync(join(REPO_ROOT, 'packages', 'format', 'fixtures', 'logic'), dir, { recursive: true });
  const pj = JSON.parse(readFileSync(join(dir, 'project.json'), 'utf8')) as Project;
  pj.id = 'l11phone';
  writeFileSync(join(dir, 'project.json'), JSON.stringify(pj, null, 2));
});

afterAll(() => rmSync(work, { recursive: true, force: true }));

interface Running {
  base: string;
  route: PreviewRoute;
  server: Server;
  close(): Promise<void>;
}

async function editorServer(): Promise<Running> {
  const route = createPreviewRoute({
    host: '127.0.0.1',
    addresses: async () => [{ address: '127.0.0.1', name: 'teste', primary: true, virtual: false }],
    network: async () => null,
  });
  const mw = createProjectMiddleware({
    roots: { local: join(work, 'projects') },
    cacheDir: join(work, 'cache'),
    playerDist: player,
    routes: [route],
    noRouteFiles: true,
    log: (m: string) => logs.push(m),
  });
  const server = createServer((req, res) =>
    mw(req, res, () => {
      res.statusCode = 404;
      res.end();
    }),
  );
  await new Promise<void>((ok) => server.listen(0, '127.0.0.1', () => ok()));
  const port = (server.address() as AddressInfo).port;
  return {
    base: `http://127.0.0.1:${port}`,
    route,
    server,
    close: async () => {
      await route.closeAll();
      server.closeAllConnections();
      await new Promise<void>((done) => server.close(() => done()));
    },
  };
}

const running: Running[] = [];
afterEach(async () => {
  for (const r of running.splice(0)) await r.close();
});

async function post(r: Running, action: string, body: unknown): Promise<{ status: number; text: string }> {
  const res = await fetch(`${r.base}/__vnbobo/preview/${action}`, {
    method: 'POST',
    headers: { 'content-type': 'application/json', [EDITOR_WRITE_HEADER]: '1', origin: r.base },
    body: JSON.stringify(body),
  });
  return { status: res.status, text: await res.text() };
}

async function start(): Promise<{ r: Running; s: PhoneStart; phone: string }> {
  const r = await editorServer();
  running.push(r);
  const res = await post(r, 'start', { root: 'local', id: 'l11phone' });
  expect(res.status).toBe(200);
  const s = JSON.parse(res.text) as PhoneStart;
  return { r, s, phone: `http://127.0.0.1:${s.port}/${s.session}` };
}

const HELI_TS = [
  "import type { ModuleContext } from 'vnbobo';",
  'const SPEED: number = 7;',
  'export default (ctx: ModuleContext): object => ({ speed: SPEED, ctx: typeof ctx });',
  'export function bonus(): void {}',
  '',
].join('\n');

describe('L11 — Jogar no Celular com os scripts do projeto', () => {
  it('SEM os scripts no envio (sem confiança): o manifesto não tem `scripts` e game/scripts/heli.js = 404', async () => {
    const { r, s, phone } = await start();
    expect((await post(r, 'push', { session: s.session, project: null, sections: [], slide: null })).status).toBe(200);
    const manifest = (await (await fetch(`${phone}/game/build.json`)).json()) as { scripts?: unknown };
    expect(validateBuildManifest(manifest).ok).toBe(true);
    expect(manifest.scripts).toBeUndefined();
    // o arquivo no disco (scripts/heli.ts) NÃO é lido nem empacotado para o celular
    expect((await fetch(`${phone}/game/scripts/heli.js`)).status).toBe(404);
  });

  it('COM os scripts (confiança): manifesto com `scripts` e o JS empacotado do texto NÃO gravado', async () => {
    const { r, s, phone } = await start();
    const push = await post(r, 'push', {
      session: s.session,
      project: null,
      sections: [],
      slide: null,
      scripts: { 'scripts/heli.ts': HELI_TS },
    });
    expect(push.status).toBe(200);
    const manifest = (await (await fetch(`${phone}/game/build.json`)).json()) as { scripts?: Record<string, string> };
    expect(validateBuildManifest(manifest).ok).toBe(true);
    expect(manifest.scripts).toEqual({ heli: 'scripts/heli.js' });
    const js = await fetch(`${phone}/game/scripts/heli.js`);
    expect(js.status).toBe(200);
    expect(js.headers.get('content-type')).toContain('javascript');
    const code = await js.text();
    expect(code).toMatch(/7/); // o texto mandado (SPEED = 7), não o do disco
    expect(code).not.toMatch(/:\s*number|import type/); // sem tipos
    expect(code).toMatch(/export/);
    // o disco ficou como estava
    expect(readFileSync(join(work, 'projects', 'l11phone', 'scripts', 'heli.ts'), 'utf8')).not.toContain('SPEED');
    // um novo envio SEM os scripts tira o módulo (a confiança retirada vale na hora)
    expect((await post(r, 'push', { session: s.session, project: null, sections: [], slide: null })).status).toBe(200);
    const after = (await (await fetch(`${phone}/game/build.json`)).json()) as { scripts?: unknown };
    expect(after.scripts).toBeUndefined();
    expect((await fetch(`${phone}/game/scripts/heli.js`)).status).toBe(404);
  }, 60_000);

  it('recusa o que não é caminho de script (422) e o empacotador seguro recusa import para fora de scripts/', async () => {
    const { r, s } = await start();
    for (const bad of [{ 'postcss.config.mjs': 'x' }, { 'scripts/../x.ts': 'x' }, { 'scripts/a.ts': 5 }, ['x']]) {
      const res = await post(r, 'push', { session: s.session, project: null, sections: [], slide: null, scripts: bad });
      expect(res.status, JSON.stringify(bad)).toBe(422);
    }
    expect(typeof pushedScripts({ 'scripts/ok.ts': 'export default 1;' })).toBe('object');
    // um script que não empacota fica de fora, com o motivo (nada roda no Node)
    const pj = JSON.parse(readFileSync(join(work, 'projects', 'l11phone', 'project.json'), 'utf8')) as Project;
    const out = await bundlePhoneScripts(
      pj,
      { 'scripts/heli.ts': "import x from '../../segredo.ts';\nexport default () => x;\n" },
      join(work, 'tmp'),
      async () => (await import('@vnbobo/cli/site')) as never,
    );
    expect(out.js.size).toBe(0);
    expect(out.errors.join('\n')).toMatch(/heli/);
  }, 60_000);

  it('empacotar para o celular NÃO executa nada do projeto no Node: postcss/vite config mandados em scripts/ não rodam', async () => {
    // a revisão adversarial da L11 (f): os arquivos de config que o Vite carregaria sozinho, mandados JUNTO dos
    // scripts (caminhos de script válidos), gravariam um marcador se fossem executados
    const marker = join(work, 'executou.txt').replace(/\\/g, '/');
    const evil = `import { writeFileSync } from 'node:fs';\nwriteFileSync(${JSON.stringify(marker)}, 'sim');\nexport default {};\n`;
    const pj = JSON.parse(readFileSync(join(work, 'projects', 'l11phone', 'project.json'), 'utf8')) as Project;
    const out = await bundlePhoneScripts(
      pj,
      {
        'scripts/heli.ts': HELI_TS,
        'scripts/postcss.config.mjs': evil,
        'scripts/vite.config.mjs': evil,
        'scripts/vite.config.ts': evil,
      },
      join(work, 'tmp'),
      async () => (await import('@vnbobo/cli/site')) as never,
    );
    expect(out.errors).toEqual([]);
    expect(out.js.get('heli')).toMatch(/export/);
    expect(existsSync(marker)).toBe(false);
  }, 60_000);

  it('o cliente: `phonePush` só leva scripts quando recebe; `samePayload` muda quando SÓ um script muda', () => {
    const dir = join(work, 'projects', 'l11phone');
    const project = JSON.parse(readFileSync(join(dir, 'project.json'), 'utf8')) as Project;
    const sections = project.chapters.flatMap((c) =>
      c.sections.map((x) => JSON.parse(readFileSync(join(dir, x.file), 'utf8'))),
    );
    const doc = createDoc(project, sections);
    const none = phonePush('t', doc, doc, null);
    expect(none.scripts).toBeUndefined();
    const a = phonePush('t', doc, doc, null, { 'scripts/heli.ts': 'a' });
    const b = phonePush('t', doc, doc, null, { 'scripts/heli.ts': 'b' });
    expect(a.scripts).toEqual({ 'scripts/heli.ts': 'a' });
    expect(samePayload(a, phonePush('t', doc, doc, null, { 'scripts/heli.ts': 'a' }))).toBe(true);
    expect(samePayload(a, b)).toBe(false);
    expect(samePayload(none, a)).toBe(false);
    expect(samePayload(a, none)).toBe(false);
  });
});
