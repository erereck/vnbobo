/**
 * Guardas da correção final do L1 (verificação de 18/10): a pasta de saída da EXPORTAÇÃO (nada é apagado sem o
 * marcador de uma exportação anterior; nunca o repositório, uma pasta acima dele, uma pasta dele fora de
 * `local/.cache/`, a pasta dos originais ou um repositório com `.git`) e o ESTADO da mudança dos perfis (passo 0 do
 * pedido 1: `local/profiles` = embutidos antes de apagá-los; metade aplicada falha). Tudo sintético, em pastas
 * temporárias (o perfil aqui é um JSON inventado com o nome de arquivo dos perfis).
 */
import { existsSync, mkdirSync, readFileSync, rmSync, symlinkSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { EXPORT_MARKER, checkExportOut, prepareExportOut } from '../src/export.ts';
import { catalogAfterMove } from '../src/pedidos.ts';
import { BUILTIN_RECORD, assessProfiles, checkProfilesMove, syncProfiles } from '../src/profiles-move.ts';
import { tempDir } from './support.ts';

const write = (file: string, content: string): void => {
  mkdirSync(dirname(file), { recursive: true });
  writeFileSync(file, content);
};

/** Um "repositório" sintético com `local/.cache` e um catálogo apontando para uma pasta de "originais". */
function fakeRepo(): { root: string; originals: string } {
  const root = tempDir('repo');
  const originals = join(tempDir('originais'), 'jogos');
  write(join(root, 'package.json'), '{"name":"x"}\n');
  write(join(root, 'packages', 'a', 'index.ts'), 'export {};\n');
  mkdirSync(join(root, 'local', '.cache'), { recursive: true });
  write(join(originals, 'Data', 'musica.mp3'), 'x');
  write(
    join(root, 'local', 'games.json'),
    JSON.stringify({
      jogo: { profile: 'generic', dataDir: join(originals, 'Data'), sources: [{ file: join(originals, 'Jogo.pptm') }] },
    }),
  );
  return { root, originals };
}

describe('exportação: a pasta de saída (--out) nunca apaga o que não é dela', () => {
  it('recusa o repositório, uma pasta acima dele e pastas dele fora de local/.cache/', () => {
    const { root } = fakeRepo();
    expect(() => checkExportOut(root, root)).toThrow(/repositório/);
    expect(() => checkExportOut(root, dirname(root))).toThrow(/repositório/);
    expect(() => checkExportOut(root, join(root, 'packages', 'saida'))).toThrow(/local\/\.cache/);
    expect(() => checkExportOut(root, join(root, 'local'))).toThrow(/local\/\.cache/);
    expect(() => checkExportOut(root, join(root, 'local', 'projects', 'vnbobo'))).toThrow(/local\/\.cache/);
    // dentro de local/.cache/, uma pasta nova: pode
    expect(() => checkExportOut(root, join(root, 'local', '.cache', 'publicar-engine', 'x', 'vnbobo'))).not.toThrow();
  });

  it('recusa a pasta dos originais (e a Data/) e uma pasta que as contém', () => {
    const { root, originals } = fakeRepo();
    expect(() => checkExportOut(root, join(originals, 'Data', 'vnbobo'))).toThrow(/original/);
    expect(() => checkExportOut(root, originals)).toThrow(/original/);
    expect(() => checkExportOut(root, dirname(originals))).toThrow(/original/);
  });

  it('pasta não vazia SEM o marcador: recusa e não apaga nada (o caso da SENTINELA)', () => {
    const { root } = fakeRepo();
    const out = join(tempDir('fora'), 'vnbobo');
    write(join(out, 'SENTINELA.txt'), 'não apague');
    write(join(out, 'sub', 'outro.txt'), 'nem este');
    expect(() => prepareExportOut(root, out)).toThrow(/não está vazia/);
    expect(readFileSync(join(out, 'SENTINELA.txt'), 'utf8')).toBe('não apague');
    expect(existsSync(join(out, 'sub', 'outro.txt'))).toBe(true);
  });

  it('pasta com .git (o repositório público): recusa mesmo com o marcador', () => {
    const { root } = fakeRepo();
    const out = join(tempDir('publico'), 'vnbobo-publico');
    write(join(out, '.git', 'HEAD'), 'ref: refs/heads/main\n');
    write(join(out, EXPORT_MARKER), '{"format":"novelo-export/1"}');
    expect(() => prepareExportOut(root, out)).toThrow(/\.git/);
    expect(existsSync(join(out, '.git', 'HEAD'))).toBe(true);
  });

  it('um arquivo no lugar da pasta: recusa', () => {
    const { root } = fakeRepo();
    const file = join(tempDir('arq'), 'vnbobo');
    write(file, 'x');
    expect(() => checkExportOut(root, file)).toThrow(/arquivo/);
  });

  it('pasta nova ou vazia: cria com o marcador; a exportação anterior (com o marcador) é substituída', () => {
    const { root } = fakeRepo();
    const out = join(tempDir('fora'), 'vnbobo');
    prepareExportOut(root, out);
    expect(JSON.parse(readFileSync(join(out, EXPORT_MARKER), 'utf8')).format).toBe('novelo-export/1');
    write(join(out, 'velho.txt'), 'da exportação anterior');
    prepareExportOut(root, out);
    expect(existsSync(join(out, 'velho.txt'))).toBe(false);
    expect(existsSync(join(out, EXPORT_MARKER))).toBe(true);
    const empty = tempDir('vazia');
    expect(() => prepareExportOut(root, empty)).not.toThrow();
  });

  it('uma junção que aponta para o repositório conta como o repositório', () => {
    const { root } = fakeRepo();
    const j = join(tempDir('juncao'), 'atalho');
    symlinkSync(root, j, process.platform === 'win32' ? 'junction' : 'dir');
    try {
      expect(() => checkExportOut(root, j)).toThrow(/repositório/);
      expect(() => checkExportOut(root, join(j, 'packages', 'x'))).toThrow(/local\/\.cache/);
    } finally {
      rmSync(j, { force: true, recursive: false });
    }
  });
});

describe('perfis para local/profiles: o estado da mudança (passo 0 do pedido 1)', () => {
  const BUILTIN = 'packages/importer/src/profiles';
  const profile = (n: number): string => `{"format":"novelo-profile/1","id":"inventado","versao":${n}}\n`;
  function repo(): string {
    const root = tempDir('perfis');
    write(
      join(root, 'local', 'games.json'),
      JSON.stringify({ a: { profile: 'subteste' }, b: { profile: 'salve' }, c: { profile: 'generic' } }, null, 2),
    );
    for (const id of ['subteste', 'salve']) {
      write(join(root, BUILTIN, `${id}.json`), profile(1));
      write(join(root, 'local', 'profiles', `${id}.json`), profile(1));
    }
    return root;
  }
  const switchCatalog = (root: string): void => {
    const file = join(root, 'local', 'games.json');
    write(file, JSON.stringify(catalogAfterMove(JSON.parse(readFileSync(file, 'utf8'))), null, 2));
  };

  it('antes: local/profiles = embutidos → ok; o embutido mudou depois da cópia → problema até o profiles-sync', () => {
    const root = repo();
    expect(assessProfiles(root)).toMatchObject({ state: 'antes', identical: { subteste: true, salve: true } });
    expect(assessProfiles(root).problems).toEqual([]);
    write(join(root, BUILTIN, 'salve.json'), profile(2)); // a F5 mexeu no embutido
    const st = assessProfiles(root);
    expect(st.identical.salve).toBe(false);
    expect(st.problems.join('\n')).toMatch(/profiles-sync/);
    const sync = syncProfiles(root);
    expect(sync.copied).toEqual(['salve']);
    expect(sync.state.problems).toEqual([]);
    expect(readFileSync(join(root, 'local', 'profiles', 'salve.json'), 'utf8')).toBe(profile(2));
    expect(existsSync(join(root, BUILTIN_RECORD))).toBe(true);
  });

  it('metade aplicada (embutidos apagados com o catálogo ainda no id, ou o contrário) FALHA', async () => {
    const root = repo();
    syncProfiles(root);
    for (const id of ['subteste', 'salve']) rmSync(join(root, BUILTIN, `${id}.json`));
    const st = assessProfiles(root);
    expect(st.state).toBe('misto');
    expect(st.problems.join('\n')).toMatch(/catálogo ainda usa o id/);
    const r = await checkProfilesMove(root, { bytesOnly: true });
    expect(r.ok).toBe(false);
    expect(r.games).toEqual([]);
    const other = repo();
    switchCatalog(other);
    expect(assessProfiles(other)).toMatchObject({ state: 'misto' });
    expect(assessProfiles(other).problems.join('\n')).toMatch(/segue\(m\) embutido/);
  });

  it('depois: confere local/profiles contra o registro do passo 0 (não é mais vazio)', () => {
    const root = repo();
    syncProfiles(root);
    for (const id of ['subteste', 'salve']) rmSync(join(root, BUILTIN, `${id}.json`));
    switchCatalog(root);
    const ok = assessProfiles(root);
    expect(ok).toMatchObject({ state: 'depois', lastFrom: 'registro', matchesLast: { subteste: true, salve: true } });
    expect(ok.problems).toEqual([]);
    write(join(root, 'local', 'profiles', 'subteste.json'), profile(9)); // perdeu a versão certa
    const bad = assessProfiles(root);
    expect(bad.matchesLast.subteste).toBe(false);
    expect(bad.problems).toHaveLength(1);
  });

  it('depois, sem o registro: compara com o HEAD (sem Git aqui = não confere = problema)', () => {
    const root = repo();
    for (const id of ['subteste', 'salve']) rmSync(join(root, BUILTIN, `${id}.json`));
    switchCatalog(root);
    const st = assessProfiles(root);
    expect(st).toMatchObject({ state: 'depois', lastFrom: 'HEAD' });
    expect(st.problems).toHaveLength(2);
  });
});
