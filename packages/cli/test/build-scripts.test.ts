// @vitest-environment node
/**
 * L04-A (F6) — o empacotador de scripts no build, fora a segurança (essa é a `bundle-security.test.ts`):
 * - via SEM o Vite (pacote portátil): `stripTypeScriptTypes` de UM arquivo, import = nota e o Publicar segue (critério
 *   (g)); o pacote portátil de verdade é SIMULADO com um gancho do Node que tira o `vite` do alcance;
 * - o lexer de imports (`scanModuleSyntax`) contra comentários, strings, modelos e regex;
 * - `eval`/`new Function` → AVISO do build (critério (c));
 * - CSP no `index.html` publicado + recusa de script embutido;
 * - `ENGINE_ACCEPT` na CLI: a fixture `logic` (campos da F6) carrega e constrói, com `game/scripts/heli.js`;
 * - desempenho (critério (e)): ~150 linhas ≤ 150 ms depois do 1º e ≤ 8 KB.
 */
import { spawnSync } from 'node:child_process';
import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';
import { afterAll, describe, expect, it } from 'vitest';
import type { BuildManifest } from '@vnbobo/format';
import { buildSite } from '../src/commands/build.ts';
import { CliError, loadProjectDir } from '../src/config.ts';
import { PLAYER_CSP, PLAYER_CSP_META, indexHtmlCspProblems, withPlayerCsp, withPlayerCspFirst } from '../src/csp.ts';
import { REPO_ROOT } from '../src/paths.ts';
import { ScriptNeedsBundlerError, bundleScript, scanModuleSyntax, unsafeCodeWarnings } from '../src/scripts.ts';
import { HELI_CONFIG, NOW, cleanupScriptWorlds, heliScript, listAll, makeScriptWorld } from './script-world.ts';

// apagar as raízes temporárias passa de 10 s com a máquina disputada (o `hookTimeout` padrão)
afterAll(() => cleanupScriptWorlds(), 120_000);

describe('scanModuleSyntax (lexer de imports da via sem o Vite)', () => {
  const kinds = (js: string): string[] =>
    scanModuleSyntax(js).map(
      (s) =>
        `${s.kind}${s.member ? `.${s.member}` : ''}${s.specifier !== undefined ? `:${s.specifier}` : ''}${s.empty ? ':vazio' : ''}`,
    );

  it('acha import estático, de efeito, namespace, dinâmico, import.meta e reexportação', () => {
    const js = [
      "import a from './a.ts';",
      'import { b, c as d } from "./b.js";',
      "import * as e from './e.mjs';",
      "import './efeito.ts';",
      "const f = await import('./f.ts');",
      'const g = import(nome);',
      'const u = import.meta.url;',
      "export * from './h.ts';",
      "export { i } from './i.ts';",
      "export {   } from 'vnbobo';",
      "import {          } from 'vnbobo';",
      'export const j = 1;',
      'export { j as k };',
      'const m = import . meta . env.MODE, n = import.meta;',
    ].join('\n');
    expect(kinds(js)).toEqual([
      'import:./a.ts',
      'import:./b.js',
      'import:./e.mjs',
      'import:./efeito.ts',
      'dynamic-import:./f.ts',
      'dynamic-import',
      'import-meta.url',
      'reexport:./h.ts',
      'reexport:./i.ts',
      'reexport:vnbobo:vazio',
      'import:vnbobo:vazio',
      'import-meta.env',
      'import-meta',
    ]);
    expect(scanModuleSyntax(js).map((s) => s.line)).toEqual([1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 14, 14]);
  });

  it('ignora "import" em comentário, string, modelo, regex, propriedade e chave de objeto', () => {
    const js = [
      '// import x from "comentario";',
      '/* import y from "bloco"; */',
      'const s = \'import z from "string"\';',
      'const t = `import ${"w"} from "modelo" ${`aninhado import("n")`}`;',
      'const r = /import [\'"]x[\'"]/g.test(s);',
      'const q = a / b / c; // divisão, não regex',
      'obj.import("x"); obj?.import("y");',
      'const o = { import: 1, export: 2 };',
      'const h = x++ / 2; // import fantasma',
      'export default { o, r, q, h, t };',
    ].join('\n');
    expect(kinds(js)).toEqual([]);
  });
});

describe('via sem o Vite (`strip`, pacote portátil)', () => {
  it('um arquivo só: tira os tipos, tira o resto de `import { type X } from "vnbobo"`, não minifica nem resolve nada', async () => {
    const w = makeScriptWorld({
      scripts: {
        'unico.ts':
          "import { type Ctx } from 'vnbobo';\nimport type { Outro } from 'vnbobo';\n" +
          'export default (ctx: Ctx): object => ({ ok: (1 as number) + 1 });\nexport function bonus(api: Outro, n: number = 1): void { void api; void n; }\n',
      },
    });
    const r = await bundleScript(w.dir, { id: 'unico', entry: 'scripts/unico.ts' }, join(w.root, 'out'), {
      bundler: 'strip',
    });
    expect(r.bundler).toBe('strip');
    const js = readFileSync(r.file, 'utf8');
    expect(js).not.toMatch(/vnbobo|: Ctx|as number|: void/);
    expect(js).toMatch(/^export default \(ctx\s+\)\s+=> \(\{ ok: \(1\s+\) \+ 1 \}\);$/m);
    expect(js.split('\n').length).toBe(5); // as linhas continuam no lugar (erros com a linha certa)
    // o JS gerado roda (módulo ES de verdade)
    const mod = (await import(pathToFileURL(r.file).href)) as { default: () => { ok: number } };
    expect(mod.default().ok).toBe(2);
  });

  it('script com import → ScriptNeedsBundlerError com as linhas; enum → mensagem do enum', async () => {
    const w = makeScriptWorld({
      scripts: {
        'com-import.ts': "import { x } from './util.ts';\nexport default () => x;\nexport * from './util.ts';\n",
        'util.ts': 'export const x = 1;\n',
        'enum.ts': 'enum A { B }\nexport default A.B;\n',
        'kit.ts': "import { clamp } from 'vnbobo/kit';\nexport default clamp;\n",
      },
    });
    const out = join(w.root, 'out');
    const e = await bundleScript(w.dir, { id: 'ci', entry: 'scripts/com-import.ts' }, out, { bundler: 'strip' }).catch(
      (x: unknown) => x,
    );
    expect(e).toBeInstanceOf(ScriptNeedsBundlerError);
    expect((e as Error).message).toMatch(/linha 1: "\.\/util\.ts", linha 3: "\.\/util\.ts"/);
    expect((e as Error).message).toMatch(/Junte o código num arquivo só ou publique pelo VNbobo completo/);
    await expect(
      bundleScript(w.dir, { id: 'kit', entry: 'scripts/kit.ts' }, out, { bundler: 'strip' }),
    ).rejects.toThrow(/"vnbobo\/kit"/);
    await expect(
      bundleScript(w.dir, { id: 'enum', entry: 'scripts/enum.ts' }, out, { bundler: 'strip' }),
    ).rejects.toThrow(/enum\/namespace/);
    expect(existsSync(join(out, 'ci.js'))).toBe(false);
  });

  it('buildSite com strip: o script de arquivo único entra; o com import fica de fora COM A NOTA e o Publicar segue', async () => {
    const w = makeScriptWorld({
      scripts: {
        'unico.ts': 'export default () => ({});\nexport function bonus(): void {}\n',
        'com-import.ts': "import { x } from './util.ts';\nexport default () => x;\n",
        'util.ts': 'export const x = 1;\n',
      },
      modules: [
        { id: 'unico', entry: 'scripts/unico.ts' },
        { id: 'composto', entry: 'scripts/com-import.ts' },
      ],
    });
    const out = join(w.paths.dist, w.id);
    const r = await buildSite(w.id, {
      paths: w.paths,
      out,
      playerDist: w.player,
      cacheDir: w.cacheDir,
      now: NOW,
      scriptBundler: 'strip',
    });
    const m = JSON.parse(readFileSync(join(out, 'game', 'build.json'), 'utf8')) as BuildManifest;
    expect(m.scripts).toEqual({ unico: 'scripts/unico.js' });
    expect(listAll(join(out, 'game', 'scripts'))).toEqual(['unico.js']);
    expect(r.notes.some((n) => /Script "composto".*não publicado/.test(n))).toBe(true);
  }, 120_000);

  it('pacote portátil SIMULADO (o `vite` fora do alcance): `auto` cai na via sem o Vite', async () => {
    const w = makeScriptWorld({
      scripts: { 'unico.ts': 'export default (): number => 7;\n' },
      modules: [{ id: 'unico', entry: 'scripts/unico.ts' }],
    });
    const hooks = join(w.root, 'sem-vite.mjs');
    writeFileSync(
      hooks,
      [
        "import { registerHooks } from 'node:module';",
        'registerHooks({',
        '  resolve(spec, ctx, next) {',
        "    if (spec === 'vite' || spec.startsWith('vite/')) {",
        '      const e = new Error("Cannot find package \'vite\'");',
        "      e.code = 'ERR_MODULE_NOT_FOUND';",
        '      throw e;',
        '    }',
        '    return next(spec, ctx);',
        '  },',
        '});',
        '',
      ].join('\n'),
    );
    const runner = join(w.root, 'roda.mts');
    const build = pathToFileURL(join(REPO_ROOT, 'packages/cli/src/commands/build.ts')).href;
    const paths = pathToFileURL(join(REPO_ROOT, 'packages/cli/src/paths.ts')).href;
    writeFileSync(
      runner,
      [
        `const { buildSite } = await import(${JSON.stringify(build)});`,
        `const { vnboboPaths } = await import(${JSON.stringify(paths)});`,
        'let vite = "importou";',
        'try { await import("vite"); } catch (e) { vite = e.code; }',
        `const r = await buildSite(${JSON.stringify(w.id)}, { paths: vnboboPaths(${JSON.stringify(w.root)}), playerDist: ${JSON.stringify(w.player)}, cacheDir: ${JSON.stringify(w.cacheDir)} });`,
        'console.log(JSON.stringify({ vite, scripts: r.manifest.scripts ?? null }));',
        '',
      ].join('\n'),
    );
    const p = spawnSync(process.execPath, ['--no-warnings', '--import', pathToFileURL(hooks).href, runner], {
      encoding: 'utf8',
      cwd: REPO_ROOT,
      timeout: 120_000,
    });
    expect(p.status, p.stderr).toBe(0);
    const out = JSON.parse(p.stdout.trim().split('\n').at(-1)!) as { vite: string; scripts: Record<string, string> };
    expect(out.vite).toBe('ERR_MODULE_NOT_FOUND');
    expect(out.scripts).toEqual({ unico: 'scripts/unico.js' });
    const js = readFileSync(join(w.paths.dist, w.id, 'game', 'scripts', 'unico.js'), 'utf8');
    expect(js).toContain('export default ()         => 7;');
  }, 150_000);
});

describe('eval e companhia: o build AVISA (a CSP do site bloqueia)', () => {
  it('unsafeCodeWarnings: eval, new Function, Function("…"), setTimeout("…"); não confunde nomes parecidos', () => {
    expect(unsafeCodeWarnings('eval("1")', 'X')[0]).toMatch(/X usa eval\(…\): o site publicado BLOQUEIA/);
    expect(unsafeCodeWarnings('new Function("a","return a")', 'X')[0]).toMatch(/new Function/);
    expect(unsafeCodeWarnings('const f=Function("return 1")', 'X')[0]).toMatch(/new Function/);
    expect(unsafeCodeWarnings('setTimeout("go()", 10)', 'X')[0]).toMatch(/setTimeout\/setInterval com texto/);
    expect(
      unsafeCodeWarnings('ctx.eval(1); isFunction(x); retrieval(2); setTimeout(() => 1, 10); medieval(3)', 'X'),
    ).toEqual([]);
  });

  it('buildSite: script com eval → nota no build (o site sai)', async () => {
    const w = makeScriptWorld({
      scripts: { 'mau.ts': "export default () => eval('1 + 1');\nexport const f = (s: string) => new Function(s);\n" },
      modules: [{ id: 'mau', entry: 'scripts/mau.ts' }],
    });
    const r = await buildSite(w.id, { paths: w.paths, playerDist: w.player, cacheDir: w.cacheDir, now: NOW });
    const warn = r.notes.filter((n) => /O script "mau"/.test(n));
    expect(warn).toHaveLength(1);
    expect(warn[0]).toMatch(/eval\(…\), new Function\(…\)/);
    expect(r.manifest.scripts).toEqual({ mau: 'scripts/mau.js' });
  }, 120_000);
});

describe('CSP do site (`csp.ts`) no index.html publicado', () => {
  it('withPlayerCsp põe a meta logo depois do charset (antes de qualquer script) e não repete', () => {
    const html =
      '<!doctype html><html><head>\n    <meta charset="UTF-8" />\n    <script type="module" src="./a.js"></script></head></html>';
    const out = withPlayerCsp(html);
    expect(out.indexOf(PLAYER_CSP_META)).toBeGreaterThan(out.indexOf('charset'));
    expect(out.indexOf(PLAYER_CSP_META)).toBeLessThan(out.indexOf('<script'));
    expect(withPlayerCsp(out)).toBe(out);
    expect(indexHtmlCspProblems(out)).toEqual([]);
    expect(PLAYER_CSP).toBe("script-src 'self'; object-src 'none'; base-uri 'self'; worker-src 'self'");
  });

  it('indexHtmlCspProblems: sem meta, outra política, script embutido, on…=, javascript:, meta depois de script', () => {
    expect(indexHtmlCspProblems('<head></head>')).toEqual(['index.html sem a meta Content-Security-Policy do site']);
    const ok = withPlayerCsp('<head><meta charset="utf-8"></head><body></body>');
    expect(indexHtmlCspProblems(ok.replace('<body>', '<body><script>alert(1)</script>'))[0]).toMatch(/script embutido/);
    expect(indexHtmlCspProblems(ok.replace('<body>', '<body><script type="application/ld+json">{}</script>'))).toEqual(
      [],
    );
    expect(indexHtmlCspProblems(ok.replace('<body>', '<body onload="x()">'))[0]).toMatch(/onload=/);
    expect(indexHtmlCspProblems(ok.replace('<body>', '<body><a href="javascript:x()">a</a>'))[0]).toMatch(
      /javascript:/,
    );
    expect(indexHtmlCspProblems(ok.replace("'self';", "'self' 'unsafe-eval';"))[0]).toMatch(/CSP diferente/);
    expect(
      indexHtmlCspProblems(`<head><script src="./a.js"></script>${PLAYER_CSP_META}</head>`).some((p) =>
        /DEPOIS/.test(p),
      ),
    ).toBe(true);
    // comentários e o <style> do aviso do file:// (R1) não contam
    expect(
      indexHtmlCspProblems(ok.replace('</head>', '<!-- <script>x</script> --><style>.a{}</style></head>')),
    ).toEqual([]);
  });

  it('withPlayerCspFirst (prévia da CLI, L04-B): a meta ANTES do cliente do Vite e uma só, mesmo com a do fonte', () => {
    // o que o Vite de desenvolvimento entrega ao passo da prévia: o cliente dele logo depois do <head>, antes do charset
    // e da meta do fonte do player (quebrada em linhas pelo Prettier)
    const html = [
      '<!doctype html><html><head>',
      '    <script type="module" src="/@vite/client"></script>',
      '',
      '    <meta charset="UTF-8" />',
      '    <meta',
      '      http-equiv="Content-Security-Policy"',
      `      content="${PLAYER_CSP}"`,
      '    />',
      '    <title>x</title>',
      '  </head><body><script type="module" src="/src/main.ts"></script></body></html>',
    ].join('\n');
    expect(indexHtmlCspProblems(html).some((p) => /DEPOIS/.test(p))).toBe(true);
    const out = withPlayerCspFirst(html);
    expect(indexHtmlCspProblems(out)).toEqual([]);
    expect((out.match(/Content-Security-Policy/g) ?? []).length).toBe(1);
    expect(out.indexOf(PLAYER_CSP_META)).toBeLessThan(out.indexOf('/@vite/client'));
    expect(out).toContain('<meta charset="UTF-8" />\n    <title>x</title>');
    expect(withPlayerCspFirst(out)).toBe(out);
    // sem <head>: o mesmo que withPlayerCsp
    expect(withPlayerCspFirst('<p>x</p>')).toBe(withPlayerCsp('<p>x</p>'));
  });

  it('o index.html REAL do player passa: sem script embutido, sem on…=, só com o módulo por src', () => {
    const html = readFileSync(join(REPO_ROOT, 'packages/player/index.html'), 'utf8');
    expect(indexHtmlCspProblems(withPlayerCsp(html))).toEqual([]);
  });

  it('buildSite: o index.html publicado sai com a CSP antes do script do player; sw.js com a revisão do html novo', async () => {
    const w = makeScriptWorld();
    const out = join(w.paths.dist, w.id);
    await buildSite(w.id, { paths: w.paths, out, playerDist: w.player, cacheDir: w.cacheDir, now: NOW });
    const html = readFileSync(join(out, 'index.html'), 'utf8');
    expect(html).toContain(`<meta charset="UTF-8" />\n    ${PLAYER_CSP_META}`);
    expect(html.indexOf(PLAYER_CSP_META)).toBeLessThan(html.indexOf('<script'));
    expect(indexHtmlCspProblems(html)).toEqual([]);
    const { createHash } = await import('node:crypto');
    const md5 = createHash('md5').update(html).digest('hex');
    expect(readFileSync(join(out, 'sw.js'), 'utf8')).toContain(md5);
  }, 120_000);

  it('buildSite: player com script EMBUTIDO → build recusado com o porquê; a saída anterior fica intacta', async () => {
    const w = makeScriptWorld({
      playerHtml:
        '<!doctype html>\n<html lang="pt-BR">\n  <head>\n    <meta charset="UTF-8" />\n    <title>VNbobo</title>\n    <!--vnbobo:head-->\n    <script>window.x = 1</script>\n    <script type="module" src="./assets/index-abc.js"></script>\n  </head>\n  <body><div id="app" onclick="go()"></div></body>\n</html>\n',
    });
    const out = join(w.paths.dist, w.id);
    const err = await buildSite(w.id, {
      paths: w.paths,
      out,
      playerDist: w.player,
      cacheDir: w.cacheDir,
      now: NOW,
    }).catch((e: unknown) => e);
    expect(err).toBeInstanceOf(CliError);
    expect((err as CliError).message).toMatch(/não combina com a CSP do site/);
    expect((err as CliError).issues.join('\n')).toMatch(/script embutido[\s\S]*onclick=/);
    expect(existsSync(join(out, 'index.html'))).toBe(false);
  }, 120_000);
});

describe('guarda da F6 na CLI (`ENGINE_ACCEPT`)', () => {
  it('a fixture `logic` (HUD, regras, temporizadores, barras, imageExpr, script) carrega; `f5: refuse` liga as guardas', () => {
    const w = makeScriptWorld({ fixture: 'logic' });
    const loaded = loadProjectDir(w.dir);
    expect(loaded.project.chapters[0]!.hud).toEqual({ slide: 'jogo.s10' });
    expect(() => loadProjectDir(w.dir, { f5: 'refuse' })).toThrow(CliError);
    try {
      loadProjectDir(w.dir, { f5: 'refuse' });
    } catch (e) {
      expect((e as CliError).issues.join('\n')).toMatch(/este projeto usa a lógica da F6 .*atualize o VNbobo/);
    }
  });

  it('buildSite da fixture `logic`: constrói, empacota scripts/heli.ts e publica os campos da F6', async () => {
    const w = makeScriptWorld({ fixture: 'logic' });
    const out = join(w.paths.dist, w.id);
    const r = await buildSite(w.id, { paths: w.paths, out, playerDist: w.player, cacheDir: w.cacheDir, now: NOW });
    expect(r.manifest.scripts).toEqual({ heli: 'scripts/heli.js' });
    const js = readFileSync(join(out, 'game', 'scripts', 'heli.js'), 'utf8');
    expect(js).toMatch(/export\s*\{/);
    const project = JSON.parse(readFileSync(join(out, 'game', 'project.json'), 'utf8')) as {
      chapters: { watches?: unknown[]; hud?: unknown }[];
    };
    expect(project.chapters[0]!.watches).toHaveLength(1);
    expect(project.chapters[0]!.hud).toEqual({ slide: 'jogo.s10' });
  }, 180_000);
});

// W19 (rename): os scripts escritos ANTES de 24/10/2026 importam de 'novelo' e 'novelo/kit' — continuam publicando
describe('W19: scripts com os nomes de antes do rename (novelo, novelo/kit)', () => {
  it('via do Vite: o Heli com novelo/kit e import type de novelo sai IGUAL ao com os nomes novos', async () => {
    const legacy = heliScript().replaceAll("'vnbobo/kit'", "'novelo/kit'").replaceAll("from 'vnbobo'", "from 'novelo'");
    expect(legacy).toContain("from 'novelo/kit'");
    expect(legacy).not.toMatch(/vnbobo/);
    const a = makeScriptWorld({ scripts: { 'heli.ts': heliScript(), 'heli-config.ts': HELI_CONFIG } });
    const b = makeScriptWorld({ scripts: { 'heli.ts': legacy, 'heli-config.ts': HELI_CONFIG } });
    const mod = { id: 'heli', entry: 'scripts/heli.ts' };
    const ra = await bundleScript(a.dir, mod, join(a.root, 'out'), { bundler: 'vite' });
    const rb = await bundleScript(b.dir, mod, join(b.root, 'out'), { bundler: 'vite' });
    expect(readFileSync(rb.file, 'utf8')).toBe(readFileSync(ra.file, 'utf8'));
  }, 120_000);

  it('via sem o Vite: o resto vazio de import { type X } from novelo sai', async () => {
    const w = makeScriptWorld({
      scripts: {
        'unico.ts':
          "import { type Ctx } from 'novelo';\nimport type { O } from 'novelo';\nexport default (ctx: Ctx, o?: O): number => 1;\n",
      },
    });
    const r = await bundleScript(w.dir, { id: 'unico', entry: 'scripts/unico.ts' }, join(w.root, 'out'), {
      bundler: 'strip',
    });
    expect(readFileSync(r.file, 'utf8')).not.toMatch(/novelo|vnbobo/);
  });
});

describe('desempenho do empacotador (critério (e): ~150 linhas ≤ 150 ms depois do 1º, ≤ 8 KB)', () => {
  it('Heli sintético (kit + import relativo) — mediana de 7 depois do 1º', async () => {
    const w = makeScriptWorld({ scripts: { 'heli.ts': heliScript(), 'heli-config.ts': HELI_CONFIG } });
    const lines = heliScript().split('\n').length + HELI_CONFIG.split('\n').length;
    expect(lines).toBeGreaterThanOrEqual(145);
    const out = join(w.root, 'out');
    const first = await bundleScript(w.dir, { id: 'heli', entry: 'scripts/heli.ts' }, out, { bundler: 'vite' });
    // regra 15 do PLANO_F6: com a máquina disputada (dezenas de processos node dos outros agentes) o relógio de parede
    // mede a fila do sistema — o limite vale no TEMPO DE CPU do processo (o rolldown roda em threads dele); a parede é
    // registrada ao lado (medida com a máquina calma: mediana 53 ms — CONTRACT da CLI, L04-A)
    const wall: number[] = [];
    const cpu: number[] = [];
    for (let i = 0; i < 7; i++) {
      const c0 = process.cpuUsage();
      wall.push((await bundleScript(w.dir, { id: 'heli', entry: 'scripts/heli.ts' }, out, { bundler: 'vite' })).ms);
      const c = process.cpuUsage(c0);
      cpu.push((c.user + c.system) / 1000);
    }
    const median = (xs: number[]): number => [...xs].sort((a, b) => a - b)[3]!;
    console.log(
      `[L04-A e] heli ${lines} linhas: 1º ${first.ms.toFixed(0)} ms; depois parede ${wall.map((t) => t.toFixed(0)).join('/')} ms ` +
        `(mediana ${median(wall).toFixed(0)}), CPU ${cpu.map((t) => t.toFixed(0)).join('/')} ms (mediana ${median(cpu).toFixed(0)}); ${first.bytes} B`,
    );
    expect(median(cpu)).toBeLessThanOrEqual(150);
    expect(first.bytes).toBeLessThanOrEqual(8 * 1024);
  }, 120_000);
});
