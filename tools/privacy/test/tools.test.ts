/**
 * As peças do `@vnbobo/privacy` além do casamento (este pacote é do L1, PLANO_F7): aplicador de diff dos PEDIDOS, o
 * pedido do catálogo, lista de permissões, fontes por assinatura (WOFF/WOFF2/`.fntdata`), `THIRD_PARTY.md`, o
 * checklist da publicação e a exportação (`node_modules` como o de um `npm ci`: terceiros por LINKS FÍSICOS e
 * `@vnbobo/*` por junção para a cópia, sem seguir as junções ao apagar; `import.meta.resolve` dentro da cópia). Tudo
 * sintético, em pastas temporárias. O portão da cópia (repetição, veredito) está em `export-gate.test.ts` (W16).
 */
import {
  existsSync,
  lstatSync,
  mkdirSync,
  readFileSync,
  readdirSync,
  realpathSync,
  statSync,
  symlinkSync,
  writeFileSync,
} from 'node:fs';
import { join } from 'node:path';
import { strToU8, zipSync } from 'fflate';
import { describe, expect, it } from 'vitest';
import { Allowlist, globToRegExp, loadAllowlist } from '../src/allowlist.ts';
import { evaluateChecklist } from '../src/checklist.ts';
import { scanArgTarget } from '../src/cli.ts';
import { mountNodeModules, parseVitestCounts, removeTree, resolveCheck, thirdPartyOutside } from '../src/export.ts';
import { inspectFont, isMsFontFileName, sniffFont } from '../src/fonts.ts';
import { applyHunks, applyPatchToDir, parsePatch } from '../src/patch.ts';
import { catalogAfterMove, readDeleteList } from '../src/pedidos.ts';
import { findStems, oneWordStems } from '../src/review.ts';
import { scanTarget } from '../src/scan.ts';
import { dirTarget, memoryTarget } from '../src/sources.ts';
import { readLockPackages, renderThirdParty } from '../src/third-party.ts';
import { makeSfnt, makeWoff, makeWoff2, synthMatcher, tempDir } from './support.ts';

const write = (file: string, content: string | Uint8Array): void => {
  mkdirSync(join(file, '..'), { recursive: true });
  writeFileSync(file, content);
};

describe('aplicador de diff (pedidos do L1 aplicados na CÓPIA)', () => {
  const ORIGINAL = ['a', 'b', 'c', 'd', 'e', 'f', 'g', 'h'].join('\n') + '\n';
  const PATCH = [
    'diff --git a/x.txt b/x.txt',
    '--- a/x.txt',
    '+++ b/x.txt',
    '@@ -2,3 +2,3 @@',
    ' b',
    '-c',
    '+C',
    ' d',
    '@@ -6,2 +6,3 @@',
    ' f',
    '+f2',
    ' g',
    'diff --git a/novo.txt b/novo.txt',
    'new file mode 100644',
    '--- /dev/null',
    '+++ b/novo.txt',
    '@@ -0,0 +1,2 @@',
    '+um',
    '+dois',
    'diff --git a/sai.txt b/sai.txt',
    '--- a/sai.txt',
    '+++ /dev/null',
    '@@ -1 +0,0 @@',
    '-x',
    '',
  ].join('\n');

  it('lê o diff (vários arquivos, novo e apagado) e aplica os trechos', () => {
    const fps = parsePatch(PATCH);
    expect(fps.map((f) => [f.oldPath, f.newPath, f.hunks.length])).toEqual([
      ['x.txt', 'x.txt', 2],
      [null, 'novo.txt', 1],
      ['sai.txt', null, 1],
    ]);
    expect(applyHunks(ORIGINAL, fps[0]?.hunks ?? [], 'x')).toBe('a\nb\nC\nd\ne\nf\nf2\ng\nh\n');
  });

  it('aceita o arquivo DESLOCADO (linhas novas acima do trecho, de outro agente) e recusa contexto que não bate', () => {
    const shifted = `novo topo 1\nnovo topo 2\n${ORIGINAL}`;
    const fp = parsePatch(PATCH)[0];
    expect(applyHunks(shifted, fp?.hunks ?? [], 'x')).toBe('novo topo 1\nnovo topo 2\na\nb\nC\nd\ne\nf\nf2\ng\nh\n');
    expect(() => applyHunks(ORIGINAL.replace('c\n', 'c mudado\n'), fp?.hunks ?? [], 'x')).toThrow(/trecho 1/);
  });

  it('numa pasta: confere TUDO antes de gravar (um trecho ruim = nada muda)', () => {
    const dir = tempDir('patch');
    write(join(dir, 'x.txt'), ORIGINAL);
    write(join(dir, 'sai.txt'), 'x\n');
    const r = applyPatchToDir(dir, PATCH, 'teste');
    expect(r.files).toEqual([
      { path: 'x.txt', action: 'alterado' },
      { path: 'novo.txt', action: 'criado' },
      { path: 'sai.txt', action: 'apagado' },
    ]);
    expect(readFileSync(join(dir, 'novo.txt'), 'utf8')).toBe('um\ndois\n');
    expect(existsSync(join(dir, 'sai.txt'))).toBe(false);

    const dir2 = tempDir('patch2');
    write(join(dir2, 'x.txt'), ORIGINAL.replace('g\n', 'G\n'));
    write(join(dir2, 'sai.txt'), 'x\n');
    expect(() => applyPatchToDir(dir2, PATCH, 'teste')).toThrow(/trecho 2/);
    expect(readFileSync(join(dir2, 'x.txt'), 'utf8')).toBe(ORIGINAL.replace('g\n', 'G\n'));
    expect(existsSync(join(dir2, 'novo.txt'))).toBe(false);
    expect(existsSync(join(dir2, 'sai.txt'))).toBe(true);
  });

  it('a lista .apagar (um caminho por linha, # comenta)', () => {
    const f = join(tempDir('apagar'), 'p.apagar');
    writeFileSync(f, '# perfis dos jogos\npackages/a.json\r\n\npackages/b.json\n');
    expect(readDeleteList(f)).toEqual(['packages/a.json', 'packages/b.json']);
    expect(readDeleteList(join(tempDir('x'), 'nao.apagar'))).toEqual([]);
  });
});

describe('pedido do catálogo (local/games.json, privado)', () => {
  it('só o campo profile dos jogos do autor vira caminho relativo à pasta do catálogo; o resto fica igual', () => {
    const before = {
      $comment: 'catálogo',
      serie: { title: 'S', profile: 'subteste', sources: [] },
      outro: { title: 'O', profile: 'salve', dataDir: 'D' },
      novo: { title: 'N', profile: 'generic', sources: [] },
      jaMovido: { title: 'J', profile: 'profiles/x.json' },
    };
    expect(catalogAfterMove(before)).toEqual({
      $comment: 'catálogo',
      serie: { title: 'S', profile: 'profiles/subteste.json', sources: [] },
      outro: { title: 'O', profile: 'profiles/salve.json', dataDir: 'D' },
      novo: { title: 'N', profile: 'generic', sources: [] },
      jaMovido: { title: 'J', profile: 'profiles/x.json' },
    });
    expect(catalogAfterMove(catalogAfterMove(before))).toEqual(catalogAfterMove(before)); // idempotente
  });
});

describe('lista de permissões', () => {
  it('glob simples: ** atravessa pastas, * não', () => {
    expect(globToRegExp('docs/**').test('docs/a/b.md')).toBe(true);
    expect(globToRegExp('**/*.md').test('a.md')).toBe(true);
    expect(globToRegExp('docs/*.md').test('docs/a/b.md')).toBe(false);
    expect(globToRegExp('a.b').test('aXb')).toBe(false);
  });

  it('casa por termo público OU pelo ID (HMAC) da entrada privada, no caminho e no tipo certos', () => {
    const al = new Allowlist([
      { id: 't', kinds: ['text'], terms: ['Título Do Jogo'], paths: ['docs/**'], reason: 'r', accepted: 'padrao' },
      { id: 'p', kinds: ['name'], entryIds: ['abc123'], paths: ['**'], reason: 'r', accepted: 'proposta' },
    ]);
    expect(al.find({ path: 'docs/x.md', kind: 'text', values: ['titulo do jogo'] })?.id).toBe('t');
    expect(al.find({ path: 'src/x.ts', kind: 'text', values: ['titulo do jogo'] })).toBeUndefined();
    expect(al.find({ path: 'docs/x.md', kind: 'name', values: ['titulo do jogo'] })).toBeUndefined();
    expect(al.find({ path: 'a', kind: 'name', values: ['qualquer'], entryId: 'abc123' })?.accepted).toBe('proposta');
  });

  it('a entrada "proposta" NÃO tira o bloqueio; "padrao"/"regra"/"autor" tiram', () => {
    const t = memoryTarget('m', { 'a.md': 'O Zumbarelo chegou.' });
    const entry = (accepted: 'proposta' | 'padrao') =>
      new Allowlist([{ id: 'x', kinds: ['name'], terms: ['zumbarelo'], paths: ['**'], reason: 'r', accepted }]);
    const prop = scanTarget(t, { matcher: synthMatcher(), allowlist: entry('proposta') }).result;
    const ok = scanTarget(t, { matcher: synthMatcher(), allowlist: entry('padrao') }).result;
    expect([prop.blockingA, prop.totals.name?.pending]).toEqual([1, 1]);
    expect([ok.blockingA, ok.totals.name?.allowed]).toEqual([0, 1]);
  });

  it('o arquivo da lista é validado (sem motivo/aceite/termos → erro); o do repositório carrega', () => {
    const f = join(tempDir('al'), 'a.json');
    writeFileSync(f, JSON.stringify({ format: 'novelo-privacy-allowlist/1', entries: [{ id: 'x', kinds: ['name'] }] }));
    expect(() => loadAllowlist(f)).toThrow(/motivo e aceite/);
    writeFileSync(f, JSON.stringify({ format: 'outro', entries: [] }));
    expect(() => loadAllowlist(f)).toThrow(/formato/);
    const repo = loadAllowlist(join(import.meta.dirname, '..', 'allowlist.json'));
    expect(repo.entries.length).toBeGreaterThan(0);
    for (const e of repo.entries) expect(['autor', 'padrao', 'regra', 'proposta']).toContain(e.accepted);
  });
});

describe('fontes por assinatura', () => {
  it('WOFF e WOFF2 da Microsoft (fornecedor/copyright) bloqueiam; OFL passa; .fntdata sempre bloqueia', () => {
    const ms = { family: 'Calibri', vendor: 'MS  ', copyright: '© Microsoft Corporation' };
    const free = {
      family: 'Livre Sans',
      vendor: 'MONO',
      license: 'This Font Software is licensed under the SIL Open Font License',
    };
    expect(inspectFont(makeWoff(ms))).toMatchObject({ format: 'woff', family: 'Calibri', verdict: 'ms' });
    expect(inspectFont(makeWoff2(ms))).toMatchObject({ format: 'woff2', family: 'Calibri', verdict: 'ms' });
    expect(inspectFont(makeWoff2(free))).toMatchObject({ format: 'woff2', verdict: 'livre' });
    expect(inspectFont(makeSfnt({ family: 'Sem Dono', vendor: 'XXXX' }))?.verdict).toBe('desconhecida');
    expect(inspectFont(new Uint8Array(4), 'fonte1.fntdata')).toMatchObject({ format: 'fntdata', verdict: 'ms' });
    expect(sniffFont(new TextEncoder().encode('não é uma fonte'))).toBeUndefined();
  });

  it('nomes de arquivo da Microsoft (comic, segoeui, calibrib…) e fonte renomeada para .png pela assinatura', () => {
    for (const n of ['comic.ttf', 'COMICBD.TTF', 'segoeui.ttf', 'calibrib.ttf', 'arlrdbd.ttf', 'x.fntdata'])
      expect(isMsFontFileName(n), n).toBe(true);
    for (const n of ['ComicRelief-Regular.woff2', 'carlito.ttf', 'arimo-latin.woff2'])
      expect(isMsFontFileName(n), n).toBe(false);
    const t = memoryTarget('m', { 'img/foto.png': makeWoff2({ family: 'Segoe UI', vendor: 'MS  ' }) });
    const r = scanTarget(t, { matcher: synthMatcher() }).result;
    expect(r.results[0]?.findings.map((f) => f.kind)).toEqual(['ms-font']);
  });
});

describe('licenças das fontes livres no site são de terceiros', () => {
  it('o e-mail do autor da fonte no LICENSE do OFL não acusa; o mesmo e-mail fora dali acusa', () => {
    const t = memoryTarget('site', {
      'game/fonts/LICENSE-fonte-livre.txt': 'Copyright 2020 Fulana (fulana@gmail.com), with Reserved Font Name.',
      'game/fonts/LICENSES.txt': 'contato fulana@gmail.com',
      'game/outro.txt': 'contato fulana@gmail.com',
    });
    const r = scanTarget(t, { matcher: synthMatcher() }).result;
    expect(r.results.map((x) => [x.path, x.findings.map((f) => f.kind)])).toEqual([['game/outro.txt', ['email']]]);
  });
});

describe('THIRD_PARTY.md (gerado do package-lock)', () => {
  const root = tempDir('lock');
  writeFileSync(
    join(root, 'package-lock.json'),
    JSON.stringify({
      packages: {
        '': { name: 'raiz' },
        'packages/a': { name: '@vnbobo/a' },
        'node_modules/@vnbobo/a': { link: true, resolved: 'packages/a' },
        'node_modules/lib-mit': { version: '1.0.0', license: 'MIT' },
        'node_modules/ferramenta': { version: '2.0.0', license: 'Apache-2.0', dev: true },
        'node_modules/ffmpeg-static': { version: '5.3.0', license: 'GPL-3.0-or-later', dev: true },
        'node_modules/@fontsource/fonte': { version: '5.0.0', license: 'OFL-1.1' },
        'node_modules/sem-licenca': { version: '0.1.0' },
      },
    }),
  );

  it('lista por licença, separa execução × desenvolvimento, avisa o GPL e o sem licença; determinístico', () => {
    const pkgs = readLockPackages(root);
    expect(pkgs.map((p) => [p.name, p.dev])).toEqual([
      ['@fontsource/fonte', false],
      ['ferramenta', true],
      ['ffmpeg-static', true],
      ['lib-mit', false],
      ['sem-licenca', false],
    ]);
    const md = renderThirdParty(pkgs, 'f'.repeat(64));
    expect(md).toBe(renderThirdParty(pkgs, 'f'.repeat(64)));
    expect(md).toMatch(/5 pacotes: 3 de execução .* e 2 só de desenvolvimento/);
    expect(md).toMatch(/`ffmpeg-static`: GPL-3\.0-or-later: só FERRAMENTA de build/);
    expect(md).toMatch(/Sem licença declarada .*`sem-licenca@0\.1\.0`/);
    expect(md).toMatch(/### OFL-1\.1 \(1\)\n\n- `@fontsource\/fonte` 5\.0\.0/);
    expect(md).not.toMatch(/@vnbobo\/a/);
  });
});

describe('checklist da publicação (na árvore exportada)', () => {
  const MIT =
    'MIT License\n\nCopyright (c) 2026 Autor\n\nPermission is hereby granted, free of charge, to any person…\n';
  const third = '# Licenças de terceiros\n\n### OFL-1.1 (1)\n\n- `@fontsource/fonte` 5.0.0\n';

  function tree(extra: Record<string, string | Uint8Array> = {}): string {
    const dir = tempDir('arvore');
    for (const [f, c] of Object.entries({
      LICENSE: MIT,
      'THIRD_PARTY.md': third,
      '.gitignore': 'node_modules/\nlocal/\n',
      'README.md': '# Engine\n',
      'packages/a/package.json': JSON.stringify({
        name: '@vnbobo/a',
        author: 'Autor <1+autor@users.noreply.github.com>',
      }),
      ...extra,
    }))
      write(join(dir, f), c);
    return dir;
  }
  const check = (dir: string) =>
    evaluateChecklist({
      root: dir,
      out: dir,
      scan: scanTarget(dirTarget(dir, 'arvore'), { matcher: synthMatcher() }).result,
    });

  it('árvore limpa: itens medidos ok (o 5 é manual: o 1º commit é do autor; o 8 e o 9 sem medida aqui)', () => {
    const c = check(tree());
    expect(c.items.map((i) => [i.n, i.status])).toEqual([
      [1, 'ok'],
      [2, 'ok'],
      [3, 'ok'],
      [4, 'ok'],
      [5, 'manual'],
      [6, 'ok'],
      [7, 'ok'],
      [8, 'nao-medido'],
      [9, 'nao-medido'],
    ]);
  });

  it('árvore suja: vazamento, .pptm, fonte da Microsoft, local/ não ignorado, e-mail que não é noreply, sem LICENSE', () => {
    const dir = tree({
      'docs/a.md': 'O Zumbarelo chegou.',
      'fixtures/x.pptm': 'PK',
      'fonts/comic.ttf': 'x',
      '.gitignore': 'node_modules/\n',
      'packages/b/package.json': JSON.stringify({ name: 'b', author: 'Fulana <fulana@gmail.com>' }),
      LICENSE: 'todos os direitos reservados',
    });
    const c = check(dir);
    const st = Object.fromEntries(c.items.map((i) => [i.n, i.status]));
    expect(st).toMatchObject({ 1: 'pendente', 2: 'pendente', 4: 'falha', 5: 'pendente', 6: 'pendente', 7: 'pendente' });
    expect(c.ok).toBe(false);
    expect(c.items[0]?.todo?.join('\n')).toMatch(/docs\/a\.md — .*name/);
  });
});

describe('exportação: node_modules como o de um npm ci (terceiros por links físicos) e limpeza que não segue junção', () => {
  it('terceiros → pastas REAIS com links físicos (realpath DENTRO da cópia); @vnbobo/* → os pacotes da CÓPIA', () => {
    const root = tempDir('repo');
    write(join(root, 'node_modules', 'lib-a', 'package.json'), JSON.stringify({ name: 'lib-a', main: 'i.js' }));
    write(join(root, 'node_modules', 'lib-a', 'i.js'), 'export default 1;\n');
    write(join(root, 'node_modules', 'lib-a', 'sub', 'deep.js'), 'export const d = 1;\n');
    write(join(root, 'node_modules', '@escopo', 'b', 'package.json'), JSON.stringify({ name: '@escopo/b' }));
    write(join(root, 'node_modules', '.bin', 'lib-a.cmd'), '@echo off\n');
    write(join(root, 'node_modules', '.vite', 'deps', 'cache.js'), '// cache do Vite: não entra\n');
    write(
      join(root, 'packages', 'x', 'package.json'),
      JSON.stringify({ name: '@vnbobo/x', type: 'module', exports: './i.js' }),
    );
    write(join(root, 'packages', 'x', 'i.js'), 'export const x = 1;\n');
    write(join(root, 'packages', 'x', 'node_modules', 'dep-aninhada', 'index.js'), 'export {};\n');
    // a junção do REPOSITÓRIO (aponta para o pacote ORIGINAL): não pode ser reaproveitada na cópia
    mkdirSync(join(root, 'node_modules', '@vnbobo'), { recursive: true });
    symlinkSync(join(root, 'packages', 'x'), join(root, 'node_modules', '@vnbobo', 'x'), 'junction');
    const out = join(root, 'local', '.cache', 'copia');
    write(
      join(out, 'packages', 'x', 'package.json'),
      JSON.stringify({ name: '@vnbobo/x', type: 'module', exports: './i.js' }),
    );
    write(join(out, 'packages', 'x', 'i.js'), 'export const x = 2;\n');
    const st = mountNodeModules(root, out, [{ name: '@vnbobo/x', dir: join(out, 'packages', 'x') }]);
    expect(st).toMatchObject({ junctions: 1, packages: 3, keptLinks: [] }); // lib-a, @escopo/b, dep-aninhada
    expect(st.linked + st.copied).toBe(6);
    expect(readdirSync(join(out, 'node_modules')).sort()).toEqual(['.bin', '@escopo', '@vnbobo', 'lib-a']);
    expect(existsSync(join(out, 'packages', 'x', 'node_modules', 'dep-aninhada', 'index.js'))).toBe(true);
    // pasta REAL (não junção), arquivo = o MESMO do repositório (link físico: nenhum byte copiado)
    expect(lstatSync(join(out, 'node_modules', 'lib-a')).isSymbolicLink()).toBe(false);
    const copyFile = join(out, 'node_modules', 'lib-a', 'sub', 'deep.js');
    if (st.copied === 0) {
      expect(statSync(copyFile).nlink).toBe(2);
      expect(statSync(copyFile).ino).toBe(statSync(join(root, 'node_modules', 'lib-a', 'sub', 'deep.js')).ino);
    }
    expect(realpathSync(copyFile).toLowerCase().startsWith(realpathSync(out).toLowerCase())).toBe(true);
    expect(thirdPartyOutside(out)).toEqual([]);
    const r = resolveCheck(out, ['@vnbobo/x', 'lib-a']);
    expect(r.find((x) => x.name === '@vnbobo/x')?.inside).toBe(true);
    // W16: o terceiro resolve DENTRO da cópia (com junção ele caía no repositório e a CLI recusava o `fflate` do kit)
    expect(r.find((x) => x.name === 'lib-a')?.inside).toBe(true);
    // arquivo NOVO no node_modules da cópia fica na cópia
    writeFileSync(join(out, 'node_modules', 'lib-a', 'novo.txt'), 'teste\n');
    expect(existsSync(join(root, 'node_modules', 'lib-a', 'novo.txt'))).toBe(false);
    // apagar a cópia desfaz as junções, solta os links físicos e NÃO esvazia o node_modules nem o pacote originais
    removeTree(out);
    expect(existsSync(out)).toBe(false);
    expect(readFileSync(join(root, 'node_modules', 'lib-a', 'sub', 'deep.js'), 'utf8')).toBe('export const d = 1;\n');
    expect(statSync(join(root, 'node_modules', 'lib-a', 'sub', 'deep.js')).nlink).toBe(1);
    expect(existsSync(join(root, 'packages', 'x', 'i.js'))).toBe(true);
    expect(existsSync(join(root, 'packages', 'x', 'node_modules', 'dep-aninhada', 'index.js'))).toBe(true);
    removeTree(root);
  });

  it('junção para o repositório (o que a montagem antiga fazia) aparece em thirdPartyOutside', () => {
    const root = tempDir('fora');
    write(join(root, 'node_modules', 'lib-a', 'i.js'), 'export default 1;\n');
    const out = join(root, 'local', '.cache', 'copia');
    mkdirSync(join(out, 'node_modules', '@escopo'), { recursive: true });
    symlinkSync(join(root, 'node_modules', 'lib-a'), join(out, 'node_modules', 'lib-a'), 'junction');
    symlinkSync(join(root, 'node_modules', 'lib-a'), join(out, 'node_modules', '@escopo', 'c'), 'junction');
    expect(thirdPartyOutside(out).sort()).toEqual(['@escopo/c', 'lib-a']);
    removeTree(root);
    expect(existsSync(root)).toBe(false);
  });

  it('removeTree numa JUNÇÃO desfaz só a junção (nunca esvazia o destino)', () => {
    const root = tempDir('rm-juncao');
    write(join(root, 'alvo', 'a.txt'), 'fica\n');
    symlinkSync(join(root, 'alvo'), join(root, 'j'), 'junction');
    removeTree(join(root, 'j'));
    expect(existsSync(join(root, 'j'))).toBe(false);
    expect(readFileSync(join(root, 'alvo', 'a.txt'), 'utf8')).toBe('fica\n');
    removeTree(root);
  });

  it('contagens do Vitest no resumo do portão', () => {
    const out =
      '\u001b[32m Test Files  3 failed | 40 passed | 2 skipped (45)\n      Tests  5 failed | 900 passed | 31 skipped | 2 todo (938)\n';
    expect(parseVitestCounts(out)).toEqual({
      passed: 900,
      failed: 5,
      skipped: 31,
      todo: 2,
      filesPassed: 40,
      filesFailed: 3,
      filesSkipped: 2,
    });
  });
});

describe('cli scan <alvo>: um arquivo solto e os caminhos da raiz dentro do repositório', () => {
  it('pasta/arquivo do repositório: prefixo da raiz (a lista de permissões por caminho vale); local/ e zip à parte', () => {
    const root = tempDir('scan-arg');
    try {
      write(join(root, 'tools', 'x', 'test', 'a.ts'), "export const e = 'fulana@gmail.com';\n");
      write(join(root, 'local', 'y', 'b.txt'), 'nada\n');
      write(join(root, 'saida.zip'), zipSync({ 'z.txt': strToU8('nada\n') }));
      expect(scanArgTarget(root, join(root, 'tools', 'x'), 'x').prefix).toBe('tools/x');
      const file = scanArgTarget(root, join(root, 'tools', 'x', 'test', 'a.ts'), 'a');
      // antes: todo alvo que não era pasta era lido como zip (e um .md quebrava com "invalid zip data")
      expect(file.target.files.map((f) => f.path)).toEqual(['a.ts']);
      expect(file.prefix).toBe('tools/x/test');
      expect(scanArgTarget(root, join(root, 'local', 'y'), 'y').prefix).toBeUndefined();
      expect(scanArgTarget(root, root, 'raiz').prefix).toBeUndefined();
      const zip = scanArgTarget(root, join(root, 'saida.zip'), 'z');
      expect(zip.target.kind).toBe('zip');
      expect(zip.target.files.map((f) => f.path)).toEqual(['z.txt']);

      const allowlist = new Allowlist([
        {
          id: 'plantado',
          kinds: ['email'],
          terms: ['fulana gmail com'],
          paths: ['tools/x/test/**'],
          reason: 'sintético',
          accepted: 'regra',
        },
      ]);
      const opts = { matcher: synthMatcher(), allowlist };
      const withPrefix = scanTarget(file.target, { ...opts, ...(file.prefix ? { prefix: file.prefix } : {}) });
      expect(withPrefix.result.results.map((r) => r.path)).toEqual(['tools/x/test/a.ts']);
      expect(withPrefix.result.blockingA).toBe(0);
      // sem o prefixo (o comportamento antigo) o caminho não casa a entrada e o mesmo arquivo bloqueia
      expect(scanTarget(file.target, opts).result.blockingA).toBe(1);
    } finally {
      removeTree(root);
    }
  });
});

describe('revisão manual dos radicais de UMA palavra (cli.ts radicais, W15)', () => {
  it('só o radical de uma palavra, com >= 4 letras e fora das palavras comuns; sem repetir', () => {
    const files = [
      'Zumbido.mp3',
      'C:\\jogo\\Data\\Trovoada.wav',
      'TemaDaFloresta.mp3',
      'coisa.png',
      'Abc.png',
      'Zumbido.ogg',
      'semponto',
    ];
    expect(oneWordStems(files.map((text) => ({ text, source: 'jogo:Data' })))).toEqual(['trovoada', 'zumbido']);
  });

  it('acha a PALAVRA inteira (não pedaço de outra), uma vez por arquivo, e pula binários', () => {
    const t = memoryTarget('arvore', {
      'test/a.test.ts': "track: 'Zumbido', bgm: 'zumbido'",
      'docs/b.md': 'zumbidos e trovoadas (outra palavra)',
      'src/c.ts': '// Trovoada no ep1',
      'img/d.png': 'Zumbido',
    });
    expect(findStems(t, ['trovoada', 'zumbido'])).toEqual([
      { stem: 'trovoada', paths: ['src/c.ts'] },
      { stem: 'zumbido', paths: ['test/a.test.ts'] },
    ]);
  });
});
