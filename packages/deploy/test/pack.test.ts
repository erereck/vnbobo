/**
 * Git escrito aqui (F7_DESENHO §4 "Envio"): hashes de blob e árvores IGUAIS aos do git de verdade (quando há Git),
 * ordem das entradas, commit sem pai, pack v2 (ida e volta pelo leitor das falsas), pkt-line, anúncio de refs e
 * `report-status` com `side-band-64k`. Medida: hashes e pack do SUB inteiro (cópia; skipIf).
 */
import { spawnSync } from 'node:child_process';
import { mkdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { afterAll, describe, expect, it } from 'vitest';
import { DEPLOY_CONFIG } from '../src/config.ts';
import {
  buildTrees,
  commitBody,
  deflateBound,
  emptyPackStats,
  FLUSH,
  gitObjectSha,
  packObjectHeader,
  packStream,
  parseAdvertisement,
  parseReportStatus,
  pktLine,
  readPktLines,
  ZERO_ID,
  type PackObject,
} from '../src/git.ts';
import { gitBlobSha, isCompressedPath, listSiteFiles, readSiteFile } from '../src/site.ts';
import { hasGit, parseCommit, parsePack, parseTree } from '../testing/index.ts';
import { cleanTemps, copyRealSite, hasRealSite, ms, recordMeasure, tempDir } from './helpers.ts';

afterAll(cleanTemps);

const git = (cwd: string, args: string[], input?: string): string => {
  const r = spawnSync('git', args, { cwd, input, encoding: 'utf8', windowsHide: true });
  if (r.status !== 0) throw new Error(r.stderr);
  return r.stdout.trim();
};

describe('objetos do git', () => {
  it.skipIf(!hasGit())('blob e árvore IGUAIS aos do git (ordem com pastas como "nome/")', () => {
    const dir = tempDir();
    const files: Record<string, string> = {
      a: 'arquivo a',
      'a.b': 'ponto',
      'a-b': 'hífen',
      ab: 'ab',
      'a/b': 'dentro de a',
      'a/c/d.json': '{"fundo":true}',
      'z/ú.txt': 'acento',
    };
    // "a" não pode ser arquivo e pasta ao mesmo tempo: o arquivo vira "a0"
    delete (files as Record<string, string>).a;
    files.a0 = 'arquivo a0';
    git(dir, ['init', '-q']);
    for (const [p, c] of Object.entries(files)) {
      mkdirSync(join(dir, ...p.split('/').slice(0, -1)), { recursive: true });
      writeFileSync(join(dir, ...p.split('/')), c);
    }
    git(dir, ['-c', 'core.autocrlf=false', 'add', '-A']);
    const root = git(dir, ['write-tree']);
    const built = buildTrees(Object.entries(files).map(([path, c]) => ({ path, sha: gitBlobSha(Buffer.from(c)) })));
    expect(built.root).toBe(root);
    for (const [p, c] of Object.entries(files)) expect(gitBlobSha(Buffer.from(c))).toBe(git(dir, ['hash-object', p]));
  });

  it('commit sem pai × com pai; identidade limpa (sem < > nem quebra de linha)', () => {
    const tree = 'a'.repeat(40);
    const when = new Date('2026-10-17T12:00:00Z');
    const semPai = parseCommit(
      commitBody({ tree, author: { name: 'fu<la>no\n', email: 'x@y' }, when, message: 'VNbobo' }),
    );
    expect(semPai).toMatchObject({ tree, parents: [], author: 'fulano <x@y> 1792238400 +0000' });
    const comPai = parseCommit(
      commitBody({ tree, parent: 'b'.repeat(40), author: { name: 'f', email: 'e' }, when, message: 'm' }),
    );
    expect(comPai.parents).toEqual(['b'.repeat(40)]);
  });

  it('caminho inválido para o git é recusado', () => {
    for (const p of ['../x', 'a//b', '.git/config', 'a/./b'])
      expect(() => buildTrees([{ path: p, sha: 'a'.repeat(40) }]), p).toThrow(/inválido/);
  });

  it('cabeçalho tipo+tamanho do pack (tamanhos de 1 a vários bytes)', () => {
    expect([...packObjectHeader('blob', 5)]).toEqual([0x35]);
    expect([...packObjectHeader('blob', 16)]).toEqual([0xb0, 0x01]);
    expect([...packObjectHeader('commit', 1_000_000)]).toEqual([0x90, 0xa4, 0xe8, 0x03]); // 0 + 36·16 + 104·2048 + 3·262144
    expect(deflateBound(100_000)).toBeGreaterThan(100_000);
  });
});

describe('pack v2', () => {
  it('ida e volta: objetos e SHA-1 conferem no leitor das falsas; conteúdo diferente do plano = erro', async () => {
    const blob = Buffer.from('conteúdo '.repeat(100));
    const media = Buffer.alloc(70_000, 7);
    const tree = buildTrees([
      { path: 'a.txt', sha: gitObjectSha('blob', blob) },
      { path: 'm/x.webp', sha: gitObjectSha('blob', media) },
    ]);
    const objs: PackObject[] = [
      { type: 'blob', sha: gitObjectSha('blob', blob), level: 6, read: () => blob },
      { type: 'blob', sha: gitObjectSha('blob', media), level: 1, read: () => media },
      ...[...tree.trees.values()].map((t): PackObject => ({ type: 'tree', sha: t.sha, level: 6, read: () => t.body })),
    ];
    const stats = emptyPackStats();
    const chunks: Uint8Array[] = [];
    for await (const c of packStream(objs, stats)) chunks.push(c);
    const pack = Buffer.concat(chunks);
    expect(stats.bytes).toBe(pack.length);
    expect(stats.byType).toEqual({ blob: 2, tree: 2, commit: 0 });
    const back = parsePack(pack);
    expect(back.map((o) => o.sha)).toEqual(objs.map((o) => o.sha));
    const rootObj = back.find((o) => o.sha === tree.root);
    expect(parseTree(rootObj?.data ?? Buffer.alloc(0)).map((e) => e.name)).toEqual(['a.txt', 'm']);
    const wrong: PackObject[] = [{ type: 'blob', sha: 'f'.repeat(40), level: 1, read: () => blob }];
    await expect(async () => {
      for await (const _ of packStream(wrong, emptyPackStats())) void _;
    }).rejects.toThrow(/conteúdo mudou/);
  });
});

describe('protocolo (pkt-line, anúncio, report-status)', () => {
  it('pkt-line e flush', () => {
    expect(pktLine('abc\n').toString()).toBe('0008abc\n');
    expect(readPktLines(Buffer.concat([pktLine('x'), FLUSH, pktLine('yz')]))).toEqual([
      Buffer.from('x'),
      null,
      Buffer.from('yz'),
    ]);
    expect(() => readPktLines(Buffer.from('00ffabc'))).toThrow(/cortada/);
  });

  it('anúncio: repositório vazio (capabilities^{}) e com refs', () => {
    const empty = Buffer.concat([
      pktLine('# service=git-receive-pack\n'),
      FLUSH,
      pktLine(`${ZERO_ID} capabilities^{}\0report-status side-band-64k agent=x\n`),
      FLUSH,
    ]);
    const a = parseAdvertisement(empty);
    expect(a.refs.size).toBe(0);
    expect([...a.capabilities]).toEqual(['report-status', 'side-band-64k', 'agent=x']);
    const full = Buffer.concat([
      pktLine('# service=git-receive-pack\n'),
      FLUSH,
      pktLine(`${'1'.repeat(40)} refs/heads/main\0report-status\n`),
      pktLine(`${'2'.repeat(40)} refs/heads/outra\n`),
      FLUSH,
    ]);
    expect(Object.fromEntries(parseAdvertisement(full).refs)).toEqual({
      'refs/heads/main': '1'.repeat(40),
      'refs/heads/outra': '2'.repeat(40),
    });
  });

  it('report-status com side-band: banda 1 (status), 2 (progresso), 3 (erro); ok e ng', () => {
    const inner = Buffer.concat([
      pktLine('unpack ok\n'),
      pktLine('ok refs/heads/a\n'),
      pktLine('ng refs/heads/b non-fast-forward\n'),
      FLUSH,
    ]);
    const band = (n: number, d: Buffer | string) => pktLine(Buffer.concat([Buffer.from([n]), Buffer.from(d)]));
    const r = parseReportStatus(Buffer.concat([band(2, 'Resolving deltas'), band(1, inner), FLUSH]), true);
    expect(r.unpack).toBe('ok');
    expect(Object.fromEntries(r.refs)).toEqual({ 'refs/heads/a': 'ok', 'refs/heads/b': 'non-fast-forward' });
    expect(r.messages).toEqual(['Resolving deltas']);
    expect(parseReportStatus(Buffer.concat([band(3, 'fatal: sem espaço'), FLUSH]), true).fatal).toBe(
      'fatal: sem espaço',
    );
    expect(parseReportStatus(inner, false).refs.get('refs/heads/a')).toBe('ok');
  });
});

describe.skipIf(!hasRealSite('subteste'))('medida: SUB inteiro (cópia)', () => {
  it('hashes de blob e pack com zlib 1 (mídia) / 6 (texto), sem rede', async () => {
    const dir = copyRealSite('subteste') as string;
    const files = listSiteFiles(dir);
    let t0 = performance.now();
    const hashed: { path: string; sha: string }[] = [];
    for (const f of files) hashed.push({ path: f.path, sha: gitBlobSha(await readSiteFile(dir, f.path)) });
    const hashMs = ms(t0);
    const objs: PackObject[] = hashed.map((h) => ({
      type: 'blob',
      sha: h.sha,
      level: isCompressedPath(h.path) ? DEPLOY_CONFIG.packZlibLevelBinary : DEPLOY_CONFIG.packZlibLevelText,
      read: () => readSiteFile(dir, h.path),
    }));
    const stats = emptyPackStats();
    t0 = performance.now();
    for await (const _ of packStream(objs, stats)) void _;
    const packMs = ms(t0);
    expect(stats.objects).toBe(files.length);
    expect(stats.bytes).toBeLessThanOrEqual(125 * 1024 * 1024);
    recordMeasure('pack', { site: 'subteste', files: files.length, hashMs, packMs, packBytes: stats.bytes });
  }, 300_000);
});
