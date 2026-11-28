// @vitest-environment node
/**
 * L04-A (F6) — critério (h) do PLANO_F6 L04: segurança do empacotador de scripts. Um projeto RECEBIDO (sintético, com
 * `postcss.config.mjs`/`vite.config.mjs` que gravam um marcador, `.env` com `VITE_SEGREDO`, arquivos "secretos" fora de
 * `scripts/`) passa por `vnbobo build`, pela prévia da CLI (GET `/game/scripts/<id>.js`) e pelo empacotador direto:
 * marcador AUSENTE, segredo ausente da saída, imports proibidos RECUSADOS com a mensagem pt-BR. Também o critério (d)
 * (`import 'lodash'`) e o `vnbobo/kit` liberado.
 */
import { existsSync, readFileSync, rmSync, symlinkSync, writeFileSync } from 'node:fs';
import { createServer } from 'node:http';
import type { AddressInfo } from 'node:net';
import { basename, join } from 'node:path';
import { afterAll, describe, expect, it } from 'vitest';
import type { BuildManifest } from '@vnbobo/format';
import { buildSite } from '../src/commands/build.ts';
import { CliError } from '../src/config.ts';
import {
  astFacts,
  astFactsOf,
  bundleScript,
  checkScriptModuleIds,
  embeddedFileInOutput,
  kitEntry,
} from '../src/scripts.ts';
import { createGameMiddleware } from '../src/server-preview.ts';
import {
  HELI_CONFIG,
  NOW,
  SECRET_ENV,
  SECRET_FILE,
  cleanupScriptWorlds,
  findInFiles,
  heliScript,
  listAll,
  makeScriptWorld,
  type ScriptWorld,
} from './script-world.ts';

// apagar as raízes temporárias passa de 10 s com a máquina disputada (o `hookTimeout` padrão)
afterAll(() => cleanupScriptWorlds(), 120_000);

const GOOD = {
  'heli.ts': heliScript(),
  'heli-config.ts': HELI_CONFIG,
  'main.ts':
    "import { x } from './util.ts';\nimport { y } from './sub/y.mjs';\nexport default { x: x + y, env: import.meta.env.VITE_SEGREDO ?? 'nada' };\n",
  'util.ts': 'export const x = 41;\n',
  'sub/y.mjs': 'export const y = 1;\n',
};

/** Cada import PROIBIDO (script → mensagem esperada). */
const ATTACKS: Record<string, { code: string; message: RegExp }> = {
  'raw-fora': {
    code: "import s from '../x?raw';\nexport default s;\n",
    message: /"\.\.\/x\?raw".*fora da pasta scripts\//,
  },
  'segredo-raw': {
    code: "import s from '../segredo.txt?raw';\nexport default s;\n",
    message: /fora da pasta scripts\//,
  },
  css: { code: "import './a.css';\nexport default 1;\n", message: /CSS, JSON, imagem e texto não entram/ },
  'fora-ts': { code: "import f from '../../fora.ts';\nexport default f;\n", message: /fora da pasta scripts\// },
  lodash: { code: "import _ from 'lodash';\nexport default _;\n", message: /"lodash".*pacote \(npm\)/ },
  'node-fs': { code: "import fs from 'node:fs';\nexport default fs;\n", message: /módulo do Node/ },
  url: { code: "import x from 'https://exemplo.com/x.js';\nexport default x;\n", message: /é um endereço/ },
  json: { code: "import j from './dados.json';\nexport default j;\n", message: /JSON/ },
  'raw-dentro': { code: "import r from './util.ts?raw';\nexport default r;\n", message: /\?raw/ },
  'url-query': { code: "import r from './util.ts?url';\nexport default r;\n", message: /não é permitido/ },
  worker: { code: "import W from './util.ts?worker';\nexport default W;\n", message: /não é permitido/ },
  'vnbobo-valor': { code: "import * as n from 'vnbobo';\nexport default n;\n", message: /só tem TIPOS/ },
  // W19 (rename): o nome de antes ('novelo') é o MESMO módulo só de tipos
  'novelo-valor': { code: "import * as n from 'novelo';\nexport default n;\n", message: /só tem TIPOS/ },
  'meta-url': {
    code: "const u = new URL('../segredo.txt', import.meta.url);\nexport default String(u);\n",
    message: /import\.meta.*não é permitido/,
  },
  'meta-glob': {
    code: "const m = import.meta.glob('../*.txt', { query: '?raw', eager: true });\nexport default m;\n",
    message: /import\.meta/,
  },
  'new-worker': {
    code: "const w = new Worker(new URL('./util.ts', import.meta.url));\nexport default w;\n",
    message: /import\.meta/,
  },
  'dinamico-fora': {
    code: "export default () => import('../segredo.txt');\n",
    message: /fora da pasta scripts\/|não entram/,
  },
  'dinamico-modelo': {
    code: 'export default (n: string) => import(`../${n}.txt`);\n',
    message: /fora da pasta|não entram/,
  },
  // (o nome do caso vira ID de módulo: "nul" agora é recusado como nome reservado do Windows)
  'zero-nulo': { code: "import x from '\\0foo';\nexport default x;\n", message: /especificador inválido/ },
  // correção final da L04-A: o import.meta ANINHADO FUNDO passava (a varredura da árvore desistia em 2.000 níveis) e o
  // Vite EMBUTIA o arquivo citado em base64 no site — os 3 aninhamentos da verificação independente
  'meta-fundo-neg': {
    code: `export default ${'!'.repeat(2100)}new URL('../segredo.txt', import.meta.url).href;\n`,
    message: /import\.meta\.url .*não é permitido/,
  },
  'meta-fundo-obj': {
    code: `export default ${'{a:'.repeat(700)}new URL('../segredo.txt', import.meta.url).href${'}'.repeat(700)};\n`,
    message: /import\.meta\.url .*não é permitido/,
  },
  'meta-fundo-call': {
    code:
      'const f = (x: unknown) => x;\n' +
      `export default ${'f('.repeat(1000)}new URL('../segredo.txt', import.meta.url).href${')'.repeat(1000)};\n`,
    message: /import\.meta\.url .*\(linha 2\) não é permitido/,
  },
  // aninhamento fundo SEM import.meta: o empacotador nativo estourava a pilha e DERRUBAVA o processo (1.100 `[`); com
  // 20.000 caía até o leitor na linha principal do Node — agora a árvore é lida no worker e o arquivo é recusado
  'aninhado-colchetes': {
    code: `export default ${'['.repeat(1100)}1${']'.repeat(1100)};\n`,
    message: /scripts\/[\w-]+\.ts tem código aninhado demais \(\d+ níveis; máximo 300\)/,
  },
  'aninhado-leitor': {
    code: `export default ${'['.repeat(20_000)}1${']'.repeat(20_000)};\n`,
    message: /aninhado demais/,
  },
  'aninhado-ternario': { code: `const c = 1;\nexport default ${'c?1:'.repeat(3000)}0;\n`, message: /aninhado demais/ },
  'aninhado-parenteses': {
    code: `export default ${'('.repeat(1200)}1${')'.repeat(1200)};\n`,
    message: /aninhado demais/,
  },
};

function attackWorld(): ScriptWorld {
  const scripts: Record<string, string> = { ...GOOD, 'a.css': 'body{color:red}', 'dados.json': '{"a":1}' };
  for (const [name, a] of Object.entries(ATTACKS)) scripts[`${name}.ts`] = a.code;
  return makeScriptWorld({ scripts });
}

describe('L04 (h) — empacotador direto (`bundleScript`, via do Vite)', () => {
  const w = attackWorld();
  const out = join(w.root, 'saida-scripts');

  it('empacota o Heli sintético (kit + import relativo) e um script com .ts/.mjs de subpasta — sem rodar nada do projeto', async () => {
    const heli = await bundleScript(w.dir, { id: 'heli', entry: 'scripts/heli.ts' }, out, { bundler: 'vite' });
    const main = await bundleScript(w.dir, { id: 'main', entry: 'scripts/main.ts' }, out, { bundler: 'vite' });
    expect(heli.bundler).toBe('vite');
    const js = readFileSync(heli.file, 'utf8');
    // um arquivo só, autocontido: nenhum import sobrou (o kit e o runtime/core entraram no pacote)
    expect(js).not.toMatch(/\bimport\s*[{(*"'`]|\bfrom\s*["']/);
    expect(js).toContain('heli-sintetico');
    expect(js).toContain('venceu');
    expect(readFileSync(main.file, 'utf8')).toContain('42');
    expect(existsSync(w.marker)).toBe(false);
    expect(findInFiles(out, [SECRET_ENV, SECRET_FILE])).toEqual([]);
    expect(listAll(out)).toEqual(['heli.js', 'main.js']);
    expect(kitEntry()).toMatch(/kit[\\/]index\.ts$/);
  }, 120_000);

  for (const [name, a] of Object.entries(ATTACKS))
    it(`recusa ${name} com a mensagem pt-BR (nada gravado, marcador ausente)`, async () => {
      const err = await bundleScript(w.dir, { id: name, entry: `scripts/${name}.ts` }, out, { bundler: 'vite' }).catch(
        (e: unknown) => e,
      );
      expect(err).toBeInstanceOf(CliError);
      expect((err as Error).message).toMatch(new RegExp(`^Módulo ${name}: `));
      expect((err as Error).message).toMatch(a.message);
      expect(existsSync(join(out, `${name}.js`))).toBe(false);
      expect(existsSync(w.marker)).toBe(false);
      expect(findInFiles(out, [SECRET_ENV, SECRET_FILE])).toEqual([]);
    }, 60_000);

  it('recusa entrada fora de scripts/, extensão errada, ID que não serve de nome de arquivo e scripts/ que é atalho', async () => {
    writeFileSync(join(w.dir, 'raiz.ts'), 'export default 1;\n');
    const cases: [{ id: string; entry: string }, RegExp][] = [
      [{ id: 'raiz', entry: 'raiz.ts' }, /dentro da pasta scripts/],
      [{ id: 'sobe', entry: 'scripts/../raiz.ts' }, /dentro da pasta scripts/],
      [{ id: 'css', entry: 'scripts/a.css' }, /\.ts, \.js ou \.mjs/],
      [{ id: '../../fora', entry: 'scripts/main.ts' }, /nome de arquivo/],
      [{ id: 'ok', entry: 'scripts/nao-existe.ts' }, /não existe/],
      [{ id: 'NUL', entry: 'scripts/main.ts' }, /nome reservado do Windows/],
      [{ id: 'com1', entry: 'scripts/main.ts' }, /nome reservado do Windows/],
    ];
    for (const [m, re] of cases) await expect(bundleScript(w.dir, m, out, { bundler: 'vite' })).rejects.toThrow(re);
    // `scripts/` como junção (atalho) para outra pasta: recusado antes do Vite
    const other = makeScriptWorld({ scripts: { 'a.ts': 'export default 1;\n' } });
    const linked = makeScriptWorld();
    const scripts = join(linked.dir, 'scripts');
    rmSync(scripts, { recursive: true, force: true }); // a pasta dos ataques sai; entra a junção
    symlinkSync(join(other.dir, 'scripts'), scripts, 'junction');
    await expect(
      bundleScript(linked.dir, { id: 'a', entry: 'scripts/a.ts' }, out, { bundler: 'vite' }),
    ).rejects.toThrow(/atalho/);
  }, 60_000);

  it('erro de sintaxe vira CliError com o arquivo (sem stack em inglês solto)', async () => {
    writeFileSync(join(w.dir, 'scripts', 'quebrado.ts'), 'export default {;\n');
    await expect(
      bundleScript(w.dir, { id: 'quebrado', entry: 'scripts/quebrado.ts' }, out, { bundler: 'vite' }),
    ).rejects.toThrow(/Módulo quebrado: erro ao empacotar scripts\/quebrado\.ts/);
  }, 60_000);
});

describe('L04 (h) — `vnbobo build` (buildSite)', () => {
  it('projeto com o script BOM: site com game/scripts/heli.js no manifesto, marcador e segredos ausentes', async () => {
    const w = makeScriptWorld({ scripts: GOOD, modules: [{ id: 'heli', entry: 'scripts/heli.ts' }] });
    const out = join(w.paths.dist, w.id);
    const r = await buildSite(w.id, { paths: w.paths, out, playerDist: w.player, cacheDir: w.cacheDir, now: NOW });
    const manifest = JSON.parse(readFileSync(join(out, 'game', 'build.json'), 'utf8')) as BuildManifest;
    expect(manifest.scripts).toEqual({ heli: 'scripts/heli.js' });
    expect(existsSync(join(out, 'game', 'scripts', 'heli.js'))).toBe(true);
    expect(r.weights.scripts).toBeGreaterThan(0);
    expect(existsSync(w.marker)).toBe(false);
    expect(findInFiles(out, [SECRET_ENV, SECRET_FILE])).toEqual([]);
    // nada novo na pasta do PROJETO (nem cache do Vite, nem node_modules)
    expect(listAll(w.dir).filter((f) => /node_modules|\.vite|dist\//.test(f))).toEqual([]);
  }, 180_000);

  it('cada import proibido RECUSA o build com a mensagem pt-BR; a saída não é criada', async () => {
    for (const name of ['raw-fora', 'css', 'fora-ts', 'lodash', 'meta-url', 'meta-fundo-obj', 'aninhado-colchetes']) {
      const w = makeScriptWorld({
        scripts: { 'mau.ts': ATTACKS[name]!.code, 'a.css': 'body{}', 'util.ts': 'export const x = 1;\n' },
        modules: [{ id: 'mau', entry: 'scripts/mau.ts' }],
      });
      const out = join(w.paths.dist, w.id);
      const err = await buildSite(w.id, {
        paths: w.paths,
        out,
        playerDist: w.player,
        cacheDir: w.cacheDir,
        now: NOW,
      }).catch((e: unknown) => e);
      expect(err, name).toBeInstanceOf(CliError);
      expect((err as Error).message, name).toMatch(ATTACKS[name]!.message);
      expect(existsSync(join(out, 'index.html')), name).toBe(false);
      expect(existsSync(w.marker), name).toBe(false);
      expect(
        findInFiles(w.root, [SECRET_ENV]).filter((h) => !/\.env/.test(h)),
        name,
      ).toEqual([]);
    }
  }, 300_000);
});

/** O middleware da prévia num servidor HTTP de verdade (127.0.0.1, porta livre). */
async function previewServer(
  mw: ReturnType<typeof createGameMiddleware>,
): Promise<{ url: string; close(): Promise<void> }> {
  const server = createServer((req, res) => mw(req, res, () => res.writeHead(404).end('next')));
  await new Promise<void>((ok) => server.listen(0, '127.0.0.1', ok));
  const port = (server.address() as AddressInfo).port;
  return {
    url: `http://127.0.0.1:${port}`,
    close: () =>
      new Promise((ok) => {
        server.closeAllConnections();
        server.close(() => ok());
      }),
  };
}

describe('L04 (h) — prévia da CLI (GET /game/scripts/<id>.js)', () => {
  it('serve o script BOM empacotado; recusa os proibidos com a mensagem; marcador ausente', async () => {
    const scripts: Record<string, string> = { ...GOOD };
    const modules = [{ id: 'heli', entry: 'scripts/heli.ts' }];
    const refused = ['raw-fora', 'css', 'fora-ts', 'lodash', 'meta-glob', 'meta-fundo-neg', 'aninhado-colchetes'];
    for (const name of refused) {
      scripts[`${name}.ts`] = ATTACKS[name]!.code;
      modules.push({ id: name, entry: `scripts/${name}.ts` });
    }
    scripts['a.css'] = 'body{}';
    const w = makeScriptWorld({ scripts, modules });
    const logs: string[] = [];
    const mw = createGameMiddleware({
      projectDir: w.dir,
      cacheDir: w.cacheDir,
      workDir: join(w.root, 'previa'),
      log: (m) => logs.push(m),
    });
    const srv = await previewServer(mw);
    try {
      const get = async (p: string): Promise<{ status: number; body: string; type: string }> => {
        const r = await fetch(`${srv.url}${p}`);
        return { status: r.status, body: await r.text(), type: r.headers.get('content-type') ?? '' };
      };
      const ok = await get('/game/scripts/heli.js');
      expect(ok.status).toBe(200);
      expect(ok.type).toMatch(/javascript/);
      expect(ok.body).toContain('heli-sintetico');
      expect(ok.body).not.toContain(SECRET_ENV);
      for (const name of refused) {
        const r = await get(`/game/scripts/${name}.js`);
        expect(r.status, name).toBe(500);
        expect(r.body, name).toMatch(ATTACKS[name]!.message);
        expect(r.body, name).not.toContain(SECRET_FILE);
      }
      expect(existsSync(w.marker)).toBe(false);
      expect(findInFiles(join(w.root, 'previa'), [SECRET_ENV, SECRET_FILE])).toEqual([]);
      // editar um arquivo IMPORTADO (não a entrada) reempacota
      writeFileSync(join(w.dir, 'scripts', 'heli-config.ts'), HELI_CONFIG.replace('meta: 5', 'meta: 77'));
      const again = await get('/game/scripts/heli.js');
      expect(again.body).toContain('77');
    } finally {
      await srv.close();
    }
  }, 180_000);
});

describe('L04-A — correção final (verificação independente de 19/10)', () => {
  it('astFacts percorre a árvore INTEIRA sem recursão (100.000 níveis) e acha o import.meta lá no fundo', () => {
    let node: unknown = {
      type: 'MemberExpression',
      computed: false,
      object: {
        type: 'MetaProperty',
        meta: { type: 'Identifier', name: 'import' },
        property: { type: 'Identifier', name: 'meta' },
        start: 7,
      },
      property: { type: 'Identifier', name: 'url' },
    };
    for (let i = 0; i < 100_000; i++) node = { type: 'UnaryExpression', operator: '!', argument: node };
    const f = astFacts({ type: 'Program', body: [node] });
    expect(f.metas).toEqual([{ member: 'url', start: 7 }]);
    expect(f.depth).toBe(100_002);
  });

  it('astFactsOf lê no worker de pilha grande: 20.000 colchetes sem derrubar o processo; parênteses contam; erro de sintaxe vem na resposta', async () => {
    const deep = await astFactsOf(`export default ${'['.repeat(20_000)}1${']'.repeat(20_000)};`, 'js');
    expect(deep.ok && deep.facts.depth).toBeGreaterThan(20_000);
    const paren = await astFactsOf('export default ((((1))));', 'js');
    expect(paren.ok && paren.facts.depth).toBe(7); // Program > Export > 4 × ParenthesizedExpression > Literal
    const meta = await astFactsOf('const u: string = (import.meta).url;\nexport default import.meta.env.MODE;', 'ts');
    expect(meta.ok && meta.facts.metas.map((m) => m.member ?? '(sozinho)').sort()).toEqual(['(sozinho)', 'env']);
    const bad = await astFactsOf('const a = 1;\nexport default {;\n', 'ts');
    expect(bad.ok).toBe(false);
    expect(!bad.ok && 'syntax' in bad && bad.syntax.message).toMatch(/Unexpected token/);
  }, 60_000);

  it('embeddedFileInOutput: `data:` que não está no código dos scripts, ou marcador de asset, é arquivo embutido', () => {
    const src = "export const png = 'data:image/png;base64,iVBORw0KGgo=';\n";
    expect(embeddedFileInOutput('var e=`data:image/png;base64,iVBORw0KGgo=`;export{e as png};', [src])).toBeNull();
    expect(
      embeddedFileInOutput('var e=new URL(`data:text/plain;base64,U0VHUkVETw==`,import.meta.url).href;', [src]),
    ).toMatch(/^data:text\/plain;base64,U0VH/);
    expect(embeddedFileInOutput('var e=new URL(`__VITE_ASSET__abc123__`,import.meta.url);', [src])).toMatch(
      /^__VITE_ASSET__/,
    );
  });

  it('VITE_* do AMBIENTE de quem roda o build NÃO entram em import.meta.env (bundleScript, vnbobo build e prévia)', async () => {
    const KEY = 'VITE_TOKEN_DO_CI_L04A';
    const VALUE = 'ghp_SEGREDO_DO_AMBIENTE_42';
    const old = process.env[KEY];
    process.env[KEY] = VALUE;
    try {
      const code =
        'export const tudo = () => ({ ...import.meta.env });\n' +
        `export const um = () => import.meta.env.${KEY};\n` +
        "export const indice = () => import.meta.env['" +
        KEY +
        "'];\n" +
        'export const chaves = () => Object.keys(import.meta.env);\n';
      const w = makeScriptWorld({
        scripts: { 'placar.ts': code },
        modules: [{ id: 'placar', entry: 'scripts/placar.ts' }],
      });
      const direct = await bundleScript(w.dir, { id: 'placar', entry: 'scripts/placar.ts' }, join(w.root, 'direto'), {
        bundler: 'vite',
      });
      const js = readFileSync(direct.file, 'utf8');
      expect(js).not.toContain(VALUE);
      expect(js).toContain('MODE'); // o env existe — só sem as variáveis do ambiente e do .env
      const out = join(w.paths.dist, w.id);
      await buildSite(w.id, { paths: w.paths, out, playerDist: w.player, cacheDir: w.cacheDir, now: NOW });
      expect(findInFiles(out, [VALUE, SECRET_ENV])).toEqual([]);
      const srv = await previewServer(
        createGameMiddleware({ projectDir: w.dir, cacheDir: w.cacheDir, workDir: join(w.root, 'previa') }),
      );
      try {
        const r = await fetch(`${srv.url}/game/scripts/placar.js`);
        expect(r.status).toBe(200);
        expect(await r.text()).not.toContain(VALUE);
      } finally {
        await srv.close();
      }
    } finally {
      if (old === undefined) delete process.env[KEY];
      else process.env[KEY] = old;
    }
  }, 180_000);

  it('a saída sai minificada e SEM comentários: nenhum //#region nem pedaço do caminho da pasta do projeto ou da engine', async () => {
    const icon = "export default 'data:image/svg+xml,%3Csvg xmlns=%22http://www.w3.org/2000/svg%22/%3E';\n";
    const w = makeScriptWorld({ scripts: { ...GOOD, 'icone.ts': icon } });
    const out = join(w.root, 'saida');
    const pieces = [basename(w.root), 'local/projects', 'scripts/', 'AppData', '3D Objects', 'packages/', 'kit/index'];
    for (const id of ['heli', 'main', 'icone']) {
      const r = await bundleScript(w.dir, { id, entry: `scripts/${id}.ts` }, out, { bundler: 'vite' });
      const js = readFileSync(r.file, 'utf8');
      expect(js, id).not.toMatch(/#region|#endregion/);
      for (const p of pieces) expect(js, `${id}: ${p}`).not.toContain(p);
      // um `data:` ESCRITO no código do script passa (a conferência da saída só pega arquivo embutido pelo Vite)
      if (id === 'icone') expect(js).toContain('data:image/svg+xml,%3Csvg');
    }
  }, 120_000);

  it('IDs de script que só diferem na caixa (ou repetidos) recusam o build e a prévia', async () => {
    expect(() =>
      checkScriptModuleIds([
        { id: 'Heli', entry: 'scripts/heli.ts' },
        { id: 'heli', entry: 'scripts/main.ts' },
      ]),
    ).toThrow(/"Heli" e "heli": os IDs só diferem em maiúsculas\/minúsculas/);
    expect(() =>
      checkScriptModuleIds([
        { id: 'a', entry: 'scripts/a.ts' },
        { id: 'a', entry: 'scripts/b.ts' },
      ]),
    ).toThrow(/aparece duas vezes/);
    expect(() =>
      checkScriptModuleIds([
        { id: 'a', entry: 'scripts/a.ts' },
        { id: 'A', entry: 'builtin:counter' },
      ]),
    ).not.toThrow();
    const w = makeScriptWorld({
      scripts: GOOD,
      modules: [
        { id: 'Heli', entry: 'scripts/heli.ts' },
        { id: 'heli', entry: 'scripts/main.ts' },
      ],
    });
    const out = join(w.paths.dist, w.id);
    await expect(
      buildSite(w.id, { paths: w.paths, out, playerDist: w.player, cacheDir: w.cacheDir, now: NOW }),
    ).rejects.toThrow(/só diferem em maiúsculas\/minúsculas/);
    expect(existsSync(join(out, 'index.html'))).toBe(false);
    const srv = await previewServer(
      createGameMiddleware({ projectDir: w.dir, cacheDir: w.cacheDir, workDir: join(w.root, 'previa') }),
    );
    try {
      const r = await fetch(`${srv.url}/game/scripts/heli.js`);
      expect(r.status).toBe(500);
      expect(await r.text()).toMatch(/só diferem em maiúsculas\/minúsculas/);
    } finally {
      await srv.close();
    }
  }, 180_000);
});
