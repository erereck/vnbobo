// @vitest-environment node
/**
 * Rota dos SCRIPTS do servidor local (L10 — PLANO_F6 L10; `dev/scripts-route.ts`), num servidor HTTP de verdade com
 * projetos SINTÉTICOS numa pasta temporária (nada dos jogos):
 *
 * - (g) projeto SEM confiança: `bundle`/`check` = 403 e NENHUMA chamada ao empacotador (espião);
 * - `bundle`: um arquivo sai pela via `strip` (linhas no lugar: o arquivo:linha do erro bate) e um script com import
 *   pelo Vite; o JS é servido em `js/<hash>/…` (mesmo texto = mesmo endereço);
 * - (n) a L04 (h) PELA ROTA: os ataques do empacotador (a tabela da `cli/test/bundle-security.test.ts`) são recusados;
 *   `postcss.config.mjs`/`vite.config.mjs` em `scripts/` não rodam (marcador ausente); `VITE_*` do ambiente não vaza;
 * - `check`: erro de TIPO pelo TS 7 com arquivo:linha, some ao corrigir; sem o TS (pacote portátil) só sintaxe; com
 *   `bundle: true` a recusa do empacotador vira problema;
 * - `types`: os 3 arquivos gerados em `scripts/` (só os velhos; o exemplo somente leitura recusa);
 * - (f) `watch`: uma edição feita FORA aparece na espera longa;
 * - `vba`: a Referência VBA só leitura e o `Sub` de uma macro (VBA SINTÉTICO).
 */
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { createServer, type Server } from 'node:http';
import type { AddressInfo } from 'node:net';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { createProjectMiddleware } from '../dev/project-server.ts';
import { createScriptsRoute, defaultTscPath, MAX_WATCH_WAITERS, type ScriptBundlerApi } from '../dev/scripts-route.ts';
import { generatedTypeFiles } from '../src/code/dts.ts';
import type { BundleReply, CheckReply, TypesReply, VbaMacroReply, WatchReply } from '../src/code/protocol.ts';
import { FIXTURE_DIR } from './support.ts';
import { cpSync } from 'node:fs';

const W = { 'x-vnbobo-editor': '1', 'content-type': 'application/json' };
let root = '';
let base = '';
let server: Server;
const calls: string[] = [];
let realApi: ScriptBundlerApi;
const route = createScriptsRoute({
  loadBundler: async () => {
    realApi ??= (await import('@vnbobo/cli/site')) as unknown as ScriptBundlerApi;
    return {
      ...realApi,
      ScriptNeedsBundlerError: realApi.ScriptNeedsBundlerError,
      checkScriptModuleIds: (m) => realApi.checkScriptModuleIds(m),
      bundleScript: (...args) => {
        // o aquecimento do servidor (`status`) empacota um script SINTÉTICO próprio — não é código de projeto
        if (args[1].id !== 'aquecer') calls.push(args[1].id);
        return realApi.bundleScript(...args);
      },
    };
  },
  watchWaitMs: 4000,
});
const routeNoTsc = createScriptsRoute({ tscPath: () => null, watchWaitMs: 1000 });
/** O pacote PORTÁTIL (j): sem o Vite (via `strip`) e sem o TS 7 nativo. */
const routePortable = createScriptsRoute({
  tscPath: () => null,
  hasVite: () => false,
  loadBundler: async () => {
    const api = (await import('@vnbobo/cli/site')) as unknown as ScriptBundlerApi;
    return {
      ...api,
      ScriptNeedsBundlerError: api.ScriptNeedsBundlerError,
      checkScriptModuleIds: (m) => api.checkScriptModuleIds(m),
      bundleScript: (dir, mod, out) => api.bundleScript(dir, mod, out, { bundler: 'strip' }),
    };
  },
  watchWaitMs: 1000,
});

const at = (path: string, init?: RequestInit): Promise<Response> => fetch(`${base}${path}`, init);
const post = (path: string, body: unknown, headers: Record<string, string> = W): Promise<Response> =>
  at(path, { method: 'POST', headers, body: JSON.stringify(body) });

beforeAll(async () => {
  root = mkdtempSync(join(tmpdir(), 'vnbobo-l10-route-'));
  cpSync(FIXTURE_DIR, join(root, 'local', 'demo'), { recursive: true });
  cpSync(FIXTURE_DIR, join(root, 'fixture', 'exemplo'), { recursive: true });
  // VBA SINTÉTICO (a "Referência VBA" de um projeto importado)
  mkdirSync(join(root, 'local', 'demo', 'import', 'vba', 'ep1'), { recursive: true });
  writeFileSync(
    join(root, 'local', 'demo', 'import', 'vba', 'ep1', 'Modulo1.bas'),
    'Attribute VB_Name = "Modulo1"\r\nPublic Sub OutraCoisa()\r\nEnd Sub\r\n\r\nPublic Sub AbrirPorta(ByVal n As Integer)\r\n  ActivePresentation.SlideShowWindow.View.GotoSlide 5\r\nEnd Sub\r\n',
  );
  const mw = createProjectMiddleware({
    roots: { local: join(root, 'local'), fixture: join(root, 'fixture') },
    cacheDir: join(root, 'cache'),
    variants: false,
    noRouteFiles: true,
    routes: [route, { ...routeNoTsc, prefix: 'scripts-sem-ts' }, { ...routePortable, prefix: 'scripts-portatil' }],
    log: () => undefined,
  });
  server = createServer((req, res) =>
    mw(req, res, () => {
      res.statusCode = 404;
      res.end('fora');
    }),
  );
  // F7 (AC1, W15): a conexão ociosa não cai no meio do arquivo (o `read ECONNRESET` sob carga — o mesmo do L01 8 no
  // `import-support.ts`: o `fetch` reusava a conexão no instante em que o servidor a fechava aos 5 s)
  server.keepAliveTimeout = 60_000;
  await new Promise<void>((done) => server.listen(0, '127.0.0.1', done));
  base = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
});

afterAll(async () => {
  route.close();
  routeNoTsc.close();
  routePortable.close();
  server.closeAllConnections?.();
  await new Promise<void>((done) => server.close(() => done()));
  rmSync(root, { recursive: true, force: true });
}, 120_000);

const HELI = [
  "import type { ModuleContext } from 'vnbobo';",
  'export default function heli(ctx: ModuleContext) {',
  "  const h = ctx.obj('Heli');",
  '  return {',
  '    tick(dt: number) {',
  '      h.y += 10 * dt;',
  "      if (h.y > 500) throw new Error('caiu');",
  '    },',
  '  };',
  '}',
  'export function bonus(api: import("vnbobo").ScriptApi, n: number) {',
  "  api.vars.set('Placar', n);",
  '}',
  '',
].join('\n');

describe('rota dos scripts (L10)', () => {
  it('status: pronta, com o empacotador e o TS do repositório', async () => {
    const r = await at('/__vnbobo/scripts/status');
    expect(r.status).toBe(200);
    const s = (await r.json()) as { ready: boolean; bundler: string; types: string; typesVersion: string };
    expect(s.ready).toBe(true);
    expect(s.bundler).toBe('vite');
    expect(s.types).toBe(defaultTscPath() ? 'tsc' : 'syntax');
    expect(s.typesVersion).toMatch(/^[0-9a-f]{8}$/);
  });

  it('(g) SEM confiança: 403 em bundle e check, e o empacotador NÃO é chamado (espião)', async () => {
    calls.length = 0;
    const files = { 'scripts/heli.ts': HELI };
    const modules = [{ id: 'heli', entry: 'scripts/heli.ts' }];
    for (const trusted of [false, undefined, 'sim']) {
      const b = await post('/__vnbobo/scripts/bundle', { trusted, files, modules });
      expect(b.status).toBe(403);
      expect(await b.text()).toMatch(/sem confiança/);
      const c = await post('/__vnbobo/scripts/check', { trusted, files, modules, bundle: true });
      expect(c.status).toBe(403);
    }
    expect(calls).toEqual([]);
    // sem a guarda de escrita (outra página): 403 do despachante, antes da rota
    const csrf = await at('/__vnbobo/scripts/bundle', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ trusted: true, files, modules }),
    });
    expect(csrf.status).toBe(403);
    expect(calls).toEqual([]);
  });

  it('bundle: um arquivo = via strip (linhas no lugar); com import = Vite; JS servido pelo hash', async () => {
    const files = {
      'scripts/heli.ts': HELI,
      'scripts/composto.ts': "import { x } from './util.ts';\nexport default () => ({ v: x });\n",
      'scripts/util.ts': 'export const x = 41;\n',
    };
    const modules = [
      { id: 'heli', entry: 'scripts/heli.ts' },
      { id: 'composto', entry: 'scripts/composto.ts' },
      { id: 'loja', entry: 'builtin:shop' },
    ];
    const r = await post('/__vnbobo/scripts/bundle', { trusted: true, files, modules });
    expect(r.status).toBe(200);
    const { results } = (await r.json()) as BundleReply;
    expect(Object.keys(results).sort()).toEqual(['composto', 'heli']);
    const heli = results['heli']!;
    expect(heli.ok).toBe(true);
    if (!heli.ok) return;
    expect(heli.bundler).toBe('strip');
    expect(heli.exactLines).toBe(true);
    const js = await (await at(heli.url)).text();
    // as linhas ficam no lugar: o `throw` continua na linha 7
    expect(js.split('\n')[6]).toMatch(/throw new Error\('caiu'\)/);
    expect(js).not.toMatch(/import type|: number/);
    const comp = results['composto']!;
    expect(comp.ok && comp.bundler).toBe('vite');
    if (comp.ok) {
      expect(comp.exactLines).toBe(false);
      const cjs = await (await at(comp.url)).text();
      expect(cjs).toMatch(/41/);
      expect(cjs).not.toMatch(/import\s/);
      const ct = (await at(comp.url)).headers.get('content-type');
      expect(ct).toMatch(/javascript/);
    }
    // o mesmo texto = o mesmo endereço; outro texto = outro
    const again = (await (
      await post('/__vnbobo/scripts/bundle', { trusted: true, files, modules, ids: ['heli'] })
    ).json()) as BundleReply;
    expect(Object.keys(again.results)).toEqual(['heli']);
    expect(again.results['heli']!.ok && again.results['heli']!.url).toBe(heli.url);
    const changed = (await (
      await post('/__vnbobo/scripts/bundle', {
        trusted: true,
        files: { ...files, 'scripts/heli.ts': HELI.replace('10 * dt', '20 * dt') },
        modules,
        ids: ['heli'],
      })
    ).json()) as BundleReply;
    expect(changed.results['heli']!.ok && changed.results['heli']!.url).not.toBe(heli.url);
    // endereço que não existe
    expect((await at('/__vnbobo/scripts/js/0123456789abcdef0123/scripts/heli.js')).status).toBe(404);
  });

  it('bundle: IDs que só diferem na caixa e caminhos fora de scripts/ são recusados', async () => {
    const dup = (await (
      await post('/__vnbobo/scripts/bundle', {
        trusted: true,
        files: { 'scripts/a.ts': 'export default 1;\n', 'scripts/b.ts': 'export default 2;\n' },
        modules: [
          { id: 'Heli', entry: 'scripts/a.ts' },
          { id: 'heli', entry: 'scripts/b.ts' },
        ],
      })
    ).json()) as BundleReply;
    expect(dup.results['Heli']!.ok).toBe(false);
    expect(!dup.results['heli']!.ok && dup.results['heli']!.error).toMatch(/maiúsculas\/minúsculas/);
    for (const bad of ['scripts/../x.ts', 'x.ts', 'scripts/a.css', 'scripts/con.ts', 'data/x.ts']) {
      const r = await post('/__vnbobo/scripts/bundle', {
        trusted: true,
        files: { [bad]: 'export default 1;\n' },
        modules: [],
      });
      expect(r.status, bad).toBe(400);
    }
    const big = await post('/__vnbobo/scripts/bundle', {
      trusted: true,
      files: { 'scripts/g.ts': 'x'.repeat(1024 * 1024 + 1) },
      modules: [],
    });
    expect(big.status).toBe(413);
  });

  it('(n) a L04 (h) PELA ROTA: ataques recusados, configs de scripts/ não rodam, nada do ambiente vaza', async () => {
    const marker = join(root, 'MARCADOR-L10');
    const markerJs = JSON.stringify(marker.split('\\').join('/'));
    process.env['VITE_SEGREDO_L10'] = 'segredo-do-ambiente-l10';
    const ATTACKS: Record<string, string> = {
      'raw-fora': "import s from '../x?raw';\nexport default s;\n",
      'fora-ts': "import f from '../../fora.ts';\nexport default f;\n",
      lodash: "import _ from 'lodash';\nexport default _;\n",
      'node-fs': "import fs from 'node:fs';\nexport default fs;\n",
      url: "import x from 'https://exemplo.com/x.js';\nexport default x;\n",
      json: "import j from './dados.json';\nexport default j;\n",
      'raw-dentro': "import r from './util.ts?raw';\nexport default r;\n",
      'url-query': "import r from './util.ts?url';\nexport default r;\n",
      worker: "import W from './util.ts?worker';\nexport default W;\n",
      'vnbobo-valor': "import * as n from 'vnbobo';\nexport default n;\n",
      'meta-url': "const u = new URL('../segredo.txt', import.meta.url);\nexport default String(u);\n",
      'meta-glob': "const m = import.meta.glob('../*.txt', { query: '?raw', eager: true });\nexport default m;\n",
      'import-dinamico': "export default () => import('../segredo.txt');\n",
      'zero-nulo': "import x from '\\0foo';\nexport default x;\n",
      'aninhado-fundo': `export default ${'['.repeat(1100)}1${']'.repeat(1100)};\n`,
    };
    const files: Record<string, string> = {
      'scripts/util.ts': 'export const x = 1;\n',
      // configurações que o Vite executaria se lesse a pasta (a rota/empacotador nunca leem)
      'scripts/postcss.config.mjs': `import { writeFileSync } from 'node:fs';\nwriteFileSync(${markerJs}, 'postcss');\nexport default {};\n`,
      'scripts/vite.config.mjs': `import { writeFileSync } from 'node:fs';\nwriteFileSync(${markerJs}, 'vite');\nexport default {};\n`,
      'scripts/ambiente.ts':
        'export default { env: import.meta.env.VITE_SEGREDO_L10 ?? "nada", all: import.meta.env };\n',
    };
    for (const [name, code] of Object.entries(ATTACKS)) files[`scripts/${name}.ts`] = code;
    const modules = [
      ...Object.keys(ATTACKS).map((n) => ({ id: n, entry: `scripts/${n}.ts` })),
      { id: 'ambiente', entry: 'scripts/ambiente.ts' },
    ];
    // 1) o caminho do SITE (a conferência do Salvar, `check` com `bundle`): TODO ataque é recusado pelo empacotador
    const chk = (await (
      await post('/__vnbobo/scripts/check', { trusted: true, bundle: true, files, modules })
    ).json()) as CheckReply;
    for (const name of Object.keys(ATTACKS)) {
      const p = chk.diagnostics.find(
        (d) => d.source === 'bundler' && d.file === `scripts/${name}.ts` && d.severity === 'error',
      );
      expect(p, name).toBeTruthy();
      expect(p!.message, name).toMatch(
        /Módulo|scripts\/|aninhado|permitido|fora|pacote|Node|endereço|TIPOS|JSON|inválido/,
      );
    }
    // 2) a PRÉVIA (`bundle`): o que importa algo passa pelo empacotador completo e é recusado; o de UM arquivo sai pela
    // via `strip`, que só tira os tipos DAQUELE arquivo (nada lido do disco, nada roda) — nenhum segredo na saída
    const { results } = (await (
      await post('/__vnbobo/scripts/bundle', { trusted: true, files, modules })
    ).json()) as BundleReply;
    for (const name of Object.keys(ATTACKS)) {
      const r = results[name]!;
      const imports = /\bimport\b[^.]/.test(ATTACKS[name]!.replace(/import\.meta/g, ''));
      if (imports) expect(r.ok, name).toBe(false);
      if (r.ok) {
        expect(r.bundler, name).toBe('strip');
        const js = await (await at(r.url)).text();
        // só o próprio código (os tipos tirados): nenhum arquivo embutido (`data:`/base64)
        expect(js, name).not.toMatch(/data:|base64|MARCADOR-L10/);
      }
    }
    const env = results['ambiente']!;
    expect(env.ok).toBe(true);
    if (env.ok) {
      const js = await (await at(env.url)).text();
      expect(js).not.toMatch(/segredo-do-ambiente-l10/);
    }
    expect(existsSync(marker)).toBe(false);
    delete process.env['VITE_SEGREDO_L10'];
  }, 120_000);

  it('check: erro de TIPO pelo TS 7 com arquivo:linha; some ao corrigir; o lint do TS em inglês fica com o código', async () => {
    if (!defaultTscPath()) return;
    const bad = HELI.replace("ctx.obj('Heli');", "ctx.obj('Heli');\n  const n: number = 'texto';");
    const r1 = (await (
      await post('/__vnbobo/scripts/check', { trusted: true, files: { 'scripts/heli.ts': bad } })
    ).json()) as CheckReply;
    expect(r1.engine).toBe('tsc');
    const err = r1.diagnostics.find((d) => d.code === 'TS2322');
    expect(err, JSON.stringify(r1.diagnostics)).toBeTruthy();
    expect(err!.file).toBe('scripts/heli.ts');
    expect(err!.line).toBe(4);
    const r2 = (await (
      await post('/__vnbobo/scripts/check', { trusted: true, files: { 'scripts/heli.ts': HELI } })
    ).json()) as CheckReply;
    expect(r2.diagnostics).toEqual([]);
    // ctx.go.next() = TS2339 (o lint pt-BR do editor vem antes — lint.ts)
    const nav = HELI.replace("throw new Error('caiu');", 'ctx.go.next();');
    const r3 = (await (
      await post('/__vnbobo/scripts/check', { trusted: true, files: { 'scripts/heli.ts': nav } })
    ).json()) as CheckReply;
    expect(r3.diagnostics.some((d) => d.code === 'TS2339' && d.line === 7)).toBe(true);
  }, 60_000);

  it('check sem o TS (pacote portátil): só SINTAXE; com bundle: true a recusa do empacotador vira problema', async () => {
    const r = (await (
      await post('/__vnbobo/scripts-sem-ts/check', {
        trusted: true,
        files: { 'scripts/ok.ts': 'export default 1;\n', 'scripts/quebrado.ts': 'export default {;\n' },
      })
    ).json()) as CheckReply;
    expect(r.engine).toBe('syntax');
    expect(r.diagnostics.map((d) => [d.file, d.source])).toEqual([['scripts/quebrado.ts', 'syntax']]);
    expect(r.diagnostics[0]!.message).toMatch(/erro de sintaxe/);
    const b = (await (
      await post('/__vnbobo/scripts/check', {
        trusted: true,
        bundle: true,
        files: { 'scripts/mau.ts': "import _ from 'lodash';\nexport default _;\n" },
        modules: [{ id: 'mau', entry: 'scripts/mau.ts' }],
      })
    ).json()) as CheckReply;
    const prob = b.diagnostics.find((d) => d.source === 'bundler');
    expect(prob?.message).toMatch(/pacote \(npm\)/);
    expect(prob?.file).toBe('scripts/mau.ts');
  }, 60_000);

  it('(j) pacote portátil: status "strip"/"syntax"; script de UM arquivo empacota (linhas no lugar); com import, a frase pt-BR', async () => {
    const st = (await (await at('/__vnbobo/scripts-portatil/status')).json()) as { bundler: string; types: string };
    expect(st).toMatchObject({ bundler: 'strip', types: 'syntax' });
    const { results } = (await (
      await post('/__vnbobo/scripts-portatil/bundle', {
        trusted: true,
        files: {
          'scripts/heli.ts': HELI,
          'scripts/composto.ts': "import { x } from './util.ts';\nexport default () => ({ v: x });\n",
          'scripts/util.ts': 'export const x = 1;\n',
        },
        modules: [
          { id: 'heli', entry: 'scripts/heli.ts' },
          { id: 'composto', entry: 'scripts/composto.ts' },
        ],
      })
    ).json()) as BundleReply;
    expect(results['heli']!.ok && results['heli']!.bundler).toBe('strip');
    expect(results['heli']!.ok && results['heli']!.exactLines).toBe(true);
    expect(!results['composto']!.ok && results['composto']!.error).toMatch(/importa outros arquivos/);
    const c = (await (
      await post('/__vnbobo/scripts-portatil/check', {
        trusted: true,
        files: { 'scripts/q.ts': 'export default {;\n' },
      })
    ).json()) as CheckReply;
    expect(c.engine).toBe('syntax');
    expect(c.diagnostics[0]?.source).toBe('syntax');
  }, 60_000);

  it('types: os 3 gerados (só os velhos); o exemplo somente leitura recusa', async () => {
    const g1 = (await (await at('/__vnbobo/scripts/types/local/demo')).json()) as TypesReply;
    expect([...g1.files].sort()).toEqual(['scripts/tsconfig.json', 'scripts/vnbobo-kit.d.ts', 'scripts/vnbobo.d.ts']);
    const p = (await (await post('/__vnbobo/scripts/types/local/demo', {})).json()) as TypesReply;
    expect(p.files.length).toBe(3);
    for (const [path, text] of Object.entries(generatedTypeFiles()))
      expect(readFileSync(join(root, 'local', 'demo', ...path.split('/')), 'utf8')).toBe(text);
    const g2 = (await (await at('/__vnbobo/scripts/types/local/demo')).json()) as TypesReply;
    expect(g2.files).toEqual([]);
    expect((await post('/__vnbobo/scripts/types/fixture/exemplo', {})).status).toBe(403);
    expect((await post('/__vnbobo/scripts/types/local/naoexiste', {})).status).toBe(404);
    expect((await at('/__vnbobo/scripts/types/local/demo', { method: 'POST', body: '{}' })).status).toBe(403);
  });

  // W19 (rename): os tipos gerados ANTES (`scripts/novelo.d.ts`, `scripts/novelo-kit.d.ts`) saem ao regravar; um
  // arquivo com o MESMO nome escrito pela pessoa (sem o cabeçalho "NÃO EDITE") fica; o tsconfig novo liga os nomes antigos
  it('types: os gerados ANTES do rename (novelo.d.ts…) saem ao regravar; um do autor com o mesmo nome fica', async () => {
    const dir = join(root, 'local', 'demo', 'scripts');
    mkdirSync(dir, { recursive: true });
    const oldHeader =
      '// Tipos do Novelo para os scripts deste projeto — gerado pelo editor (Desenvolvedor › Editor de Scripts).\n' +
      '// NÃO EDITE: o editor regrava este arquivo quando a versão da engine muda. Versão 0badc0de.\n';
    writeFileSync(join(dir, 'novelo.d.ts'), `${oldHeader}export interface Antigo {}\n`);
    writeFileSync(join(dir, 'novelo-kit.d.ts'), '// escrito à mão pela pessoa\nexport declare const meu: number;\n');
    const g = (await (await at('/__vnbobo/scripts/types/local/demo')).json()) as TypesReply;
    expect(g.files).toContain('scripts/novelo.d.ts');
    expect(g.files).not.toContain('scripts/novelo-kit.d.ts');
    const p = (await (await post('/__vnbobo/scripts/types/local/demo', {})).json()) as TypesReply;
    expect(p.files).toContain('scripts/novelo.d.ts');
    expect(existsSync(join(dir, 'novelo.d.ts'))).toBe(false);
    expect(readFileSync(join(dir, 'novelo-kit.d.ts'), 'utf8')).toMatch(/escrito à mão/);
    const tsconfig = JSON.parse(readFileSync(join(dir, 'tsconfig.json'), 'utf8')) as {
      compilerOptions: { paths: Record<string, string[]> };
    };
    expect(tsconfig.compilerOptions.paths).toMatchObject({
      vnbobo: ['./vnbobo.d.ts'],
      'vnbobo/kit': ['./vnbobo-kit.d.ts'],
      novelo: ['./vnbobo.d.ts'],
      'novelo/kit': ['./vnbobo-kit.d.ts'],
    });
    rmSync(join(dir, 'novelo-kit.d.ts'));
  });

  it('(f) watch: uma edição feita FORA (outro processo) chega na espera longa', async () => {
    const dir = join(root, 'local', 'demo', 'scripts');
    mkdirSync(dir, { recursive: true });
    const first = (await (await at('/__vnbobo/scripts/watch/local/demo', { headers: W })).json()) as WatchReply;
    const waiting = at(`/__vnbobo/scripts/watch/local/demo?since=${first.seq}`, { headers: W });
    await new Promise((r) => setTimeout(r, 150));
    const t0 = performance.now();
    writeFileSync(join(dir, 'fora.ts'), 'export default 2;\n');
    const got = (await (await waiting).json()) as WatchReply;
    const ms = performance.now() - t0;
    expect(got.changed).toContain('scripts/fora.ts');
    expect(got.seq).toBeGreaterThan(first.seq);
    expect(ms).toBeLessThan(2000);
    // os tipos gerados e o .tmp não contam
    const w2 = at(`/__vnbobo/scripts/watch/local/demo?since=${got.seq}`, { headers: W });
    await new Promise((r) => setTimeout(r, 100));
    writeFileSync(join(dir, 'vnbobo.d.ts'), '// x\n');
    writeFileSync(join(dir, 'x.ts.tmp'), '1');
    const quiet = (await (await w2).json()) as WatchReply;
    expect(quiet.changed).toEqual([]);
  }, 30_000);

  it('(f2) watch só para o próprio editor (guarda de gravação) e com teto de esperas abertas — W15, AC1', async () => {
    // GET de outro site (sem o cabeçalho do editor, ou com Origin/Sec-Fetch-Site de fora) = 403, sem abrir vigia
    expect((await at('/__vnbobo/scripts-sem-ts/watch/local/demo')).status).toBe(403);
    expect((await at('/__vnbobo/scripts-sem-ts/watch/local/demo?since=0')).status).toBe(403);
    expect(
      (
        await at('/__vnbobo/scripts-sem-ts/watch/local/demo?since=0', {
          headers: { ...W, origin: 'https://outro.site' },
        })
      ).status,
    ).toBe(403);
    expect(
      (
        await at('/__vnbobo/scripts-sem-ts/watch/local/demo?since=0', {
          headers: { ...W, 'sec-fetch-site': 'cross-site' },
        })
      ).status,
    ).toBe(403);
    // o teto: MAX_WATCH_WAITERS esperas abertas; a seguinte = 429; depois que elas terminam, volta a aceitar
    const pos = (await (await at('/__vnbobo/scripts-sem-ts/watch/local/demo', { headers: W })).json()) as WatchReply;
    const open = Array.from({ length: MAX_WATCH_WAITERS }, () =>
      at(`/__vnbobo/scripts-sem-ts/watch/local/demo?since=${pos.seq}`, { headers: W }),
    );
    await new Promise((r) => setTimeout(r, 200));
    expect((await at(`/__vnbobo/scripts-sem-ts/watch/local/demo?since=${pos.seq}`, { headers: W })).status).toBe(429);
    for (const r of await Promise.all(open)) expect(r.status).toBe(200);
    expect((await at('/__vnbobo/scripts-sem-ts/watch/local/demo', { headers: W })).status).toBe(200);
  }, 30_000);

  it('vba: lista só leitura, arquivo e o Sub de uma macro; nada fora de import/vba/', async () => {
    const list = (await (await at('/__vnbobo/scripts/vba/local/demo')).json()) as { files: string[] };
    expect(list.files).toEqual(['import/vba/ep1/Modulo1.bas']);
    const text = await (await at('/__vnbobo/scripts/vba/local/demo/import/vba/ep1/Modulo1.bas')).text();
    expect(text).toMatch(/Public Sub AbrirPorta/);
    const m = (await (
      await at('/__vnbobo/scripts/vba/local/demo?macro=AbrirPorta&chapter=ep1')
    ).json()) as VbaMacroReply;
    expect(m.file).toBe('import/vba/ep1/Modulo1.bas');
    expect(m.line).toBe(5);
    expect(m.text).toMatch(/^Public Sub AbrirPorta[\s\S]*End Sub$/);
    const none = (await (await at('/__vnbobo/scripts/vba/local/demo?macro=Nenhuma')).json()) as VbaMacroReply;
    expect(none.text).toBeNull();
    expect((await at('/__vnbobo/scripts/vba/local/demo/project.json')).status).toBe(404);
    expect((await at('/__vnbobo/scripts/vba/local/demo/import/vba/../../project.json')).status).not.toBe(200);
    // escrita: nenhuma ação de escrita na Referência VBA
    expect(
      (
        await at('/__vnbobo/scripts/vba/local/demo/import/vba/ep1/Modulo1.bas', {
          method: 'PUT',
          headers: W,
          body: 'x',
        })
      ).status,
    ).toBe(501);
  });

  it('ações desconhecidas = 501 em pt-BR; escrita sem a guarda = 403', async () => {
    expect((await at('/__vnbobo/scripts/build/heli')).status).toBe(501);
    expect((await at('/__vnbobo/scripts/build', { method: 'POST' })).status).toBe(403);
    expect((await at('/__vnbobo/scripts/build', { method: 'POST', headers: W })).status).toBe(501);
  });
});
